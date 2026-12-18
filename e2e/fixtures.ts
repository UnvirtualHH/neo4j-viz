import { test as base, expect, type Page } from "@playwright/test";
import neo4j, { type Driver } from "neo4j-driver";

export { expect };

/** The database the tests use; defaults to the one from docker-compose. */
export const database = {
  uri: process.env.NEO4J_URI ?? "bolt://localhost:7687",
  user: process.env.NEO4J_USER ?? "neo4j",
  password: process.env.NEO4J_PASSWORD ?? "devpassword",
};

/** Everything the tests create carries this label or name prefix. */
export const LABEL = "E2E";
export const PREFIX = "e2e ";

type Cypher = <T = Record<string, unknown>>(
  query: string,
  params?: Record<string, unknown>
) => Promise<T[]>;

type Point = { x: number; y: number };

export class App {
  constructor(readonly page: Page) {}

  get editor() {
    return this.page.locator(".editor-input");
  }

  /** Opens the editor if it is folded away into the tray. */
  async openEditor() {
    if (await this.editor.isVisible()) return;
    await this.page.locator(".floating-dialog-tray button").first().click();
    await expect(this.editor).toBeVisible();
  }

  /** Replaces the editor text, as if typed. */
  async type(query: string) {
    await this.openEditor();
    await this.editor.click();
    await this.page.keyboard.press("ControlOrMeta+A");
    await this.page.keyboard.insertText(query);
  }

  /** Runs a query with Ctrl+Enter and waits until the graph shows `nodes`. */
  async run(query: string, nodes: number) {
    await this.type(query);
    await this.page.keyboard.press("Escape"); // closes suggestions
    await this.editor.press("ControlOrMeta+Enter");
    await expect.poll(() => this.counts().then((c) => c.nodes)).toBe(nodes);
    await this.settle();
  }

  /** Nodes and relationships on screen. */
  counts() {
    return this.page.evaluate(() => {
      const { graph } = window.__graph();
      return {
        nodes: graph.getNodes().length,
        edges: graph.getEdges().length,
      };
    });
  }

  /** Waits until the layout has come to rest. */
  async settle() {
    let last = "";
    await expect
      .poll(
        async () => {
          const now = await this.page.evaluate(() =>
            window
              .__graph()
              .graph.getNodes()
              .map((n) => `${Math.round(n.x)},${Math.round(n.y)}`)
              .join(";")
          );
          const still = now === last;
          last = now;
          return still;
        },
        { intervals: [250], timeout: 15_000 }
      )
      .toBe(true);
  }

  /** Where the node named `name` is on the page. */
  async nodeAt(name: string): Promise<Point> {
    const point = await this.page.evaluate((name) => {
      const { graph, viewport } = window.__graph();
      const node = graph
        .getNodes()
        .find((n) => n.model.properties.name === name);
      if (!node) return null;
      const p = viewport.toScreen(node.x, node.y);
      return { x: p.x, y: p.y };
    }, name);
    if (!point) throw new Error(`No node "${name}" on screen`);
    return point;
  }

  /** Opens the context menu of the node named `name`. */
  async nodeMenu(name: string) {
    const { x, y } = await this.nodeAt(name);
    await this.page.mouse.click(x, y, { button: "right" });
  }

  /** The notice's "Undo" button. */
  get undoButton() {
    return this.page.getByRole("button", { name: "Undo", exact: true });
  }
}

export const test = base.extend<
  { app: App; cypher: Cypher },
  { driver: Driver }
>({
  driver: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures a function needs from this pattern, so it must be there
    async ({}, use) => {
      const driver = neo4j.driver(
        database.uri,
        neo4j.auth.basic(database.user, database.password)
      );
      await driver.getServerInfo();
      await use(driver);
      await driver.close();
    },
    { scope: "worker" },
  ],

  cypher: async ({ driver }, use) => {
    const run: Cypher = async (query, params = {}) => {
      const { records } = await driver.executeQuery(query, params);
      return records.map((r) => r.toObject()) as never;
    };
    const cleanUp = () =>
      run(
        `MATCH (n) WHERE n:${LABEL} OR n.name STARTS WITH $prefix
         DETACH DELETE n`,
        { prefix: PREFIX }
      );
    await cleanUp();
    await use(run);
    await cleanUp();
  },

  app: async ({ page }, use) => {
    // Signed in as after a reload: the app restores the session from
    // sessionStorage, the same place it keeps it itself.
    await page.addInitScript((db) => {
      sessionStorage.setItem(
        "neo4j-connection-session",
        JSON.stringify({ uri: db.uri, user: db.user, password: db.password })
      );
      localStorage.setItem("locale", "en");
    }, database);
    await page.goto("/");
    await page.waitForFunction(() => typeof window.__graph === "function");
    await use(new App(page));
  },
});
