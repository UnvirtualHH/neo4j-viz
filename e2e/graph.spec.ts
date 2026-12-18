import { expect, LABEL, PREFIX, test } from "./fixtures";

const anna = `${PREFIX}Anna`;
const ben = `${PREFIX}Ben`;

test.beforeEach(async ({ cypher }) => {
  await cypher(
    `CREATE (:${LABEL} {name: $anna, age: 30})-[:KNOWS]->(:${LABEL} {name: $ben})`,
    { anna, ben }
  );
});

test("shows a query result as a graph", async ({ app }) => {
  await app.run(`MATCH (n:${LABEL})-[r]-(m) RETURN n, r, m`, 2);
  expect(await app.counts()).toEqual({ nodes: 2, edges: 1 });
  await expect(app.page.getByText("2 Nodes")).toBeVisible();
});

test("creates a node with the + button and undoes it", async ({
  app,
  cypher,
}) => {
  await app.run(`MATCH (n:${LABEL}) RETURN n`, 2);
  const clara = `${PREFIX}Clara`;

  await app.page.getByTitle("New node (or right-click on empty space)").click();
  await app.page.getByPlaceholder("Label, e.g. Person").fill(LABEL);
  await app.page.getByPlaceholder("Name (optional)").fill(clara);
  await app.page.getByRole("button", { name: "Create", exact: true }).click();

  await expect
    .poll(() => cypher("MATCH (n {name: $clara}) RETURN n", { clara }))
    .toHaveLength(1);
  await expect.poll(() => app.counts().then((c) => c.nodes)).toBe(3);

  await app.undoButton.click();
  await expect
    .poll(() => cypher("MATCH (n {name: $clara}) RETURN n", { clara }))
    .toHaveLength(0);
  await expect.poll(() => app.counts().then((c) => c.nodes)).toBe(2);
});

test("keeps a dragged node where it is dropped", async ({ app }) => {
  await app.run(`MATCH (n:${LABEL})-[r]-(m) RETURN n, r, m`, 2);
  const from = await app.nodeAt(ben);
  const drop = { x: from.x + 120, y: from.y + 80 };

  const { mouse } = app.page;
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move(drop.x, drop.y, { steps: 8 });
  await mouse.up();

  // The layout (in its worker) runs on around the pinned node.
  await app.settle();
  const now = await app.nodeAt(ben);
  expect(Math.abs(now.x - drop.x)).toBeLessThan(2);
  expect(Math.abs(now.y - drop.y)).toBeLessThan(2);
});

test("links two nodes with Shift + drag", async ({ app, cypher }) => {
  await app.run(`MATCH (n:${LABEL}) RETURN n`, 2);
  const from = await app.nodeAt(ben);
  const to = await app.nodeAt(anna);

  const { mouse, keyboard } = app.page;
  await keyboard.down("Shift");
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await mouse.move(to.x, to.y, { steps: 5 });
  await mouse.up();
  await keyboard.up("Shift");

  await app.page.getByPlaceholder("Type, e.g. KNOWS").fill("E2E_LIKES");
  await app.page.getByRole("button", { name: "Create", exact: true }).click();

  await expect
    .poll(() =>
      cypher("MATCH ({name: $ben})-[r:E2E_LIKES]->({name: $anna}) RETURN r", {
        anna,
        ben,
      })
    )
    .toHaveLength(1);
  await expect.poll(() => app.counts().then((c) => c.edges)).toBe(1);
});

test("edits a property and undoes it with Ctrl+Z", async ({ app, cypher }) => {
  await app.run(`MATCH (n:${LABEL}) RETURN n`, 2);
  const age = () =>
    cypher<{ age: number }>("MATCH (n {name: $anna}) RETURN n.age AS age", {
      anna,
    }).then((rows) => Number(rows[0]?.age));

  await app.nodeMenu(anna);
  await app.page.getByRole("menuitem", { name: "Properties" }).click();
  await app.page.getByRole("button", { name: "30", exact: true }).click();
  await app.page.keyboard.press("ControlOrMeta+A");
  await app.page.keyboard.insertText("31");
  await app.page.keyboard.press("Enter");
  await app.page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(age).toBe(31);

  // Undo outside any text field: the whole page listens for Ctrl+Z.
  await app.page.mouse.click(5, 400);
  await app.page.keyboard.press("ControlOrMeta+Z");
  await expect.poll(age).toBe(30);
});

test("deletes a node and brings it back", async ({ app, cypher }) => {
  await app.run(`MATCH (n:${LABEL})-[r]-(m) RETURN n, r, m`, 2);
  const people = () =>
    cypher(
      `MATCH (a:${LABEL} {name: $anna, age: 30})-[:KNOWS]->(b {name: $ben})
       RETURN a`,
      { anna, ben }
    );

  await app.nodeMenu(anna);
  await app.page.getByRole("menuitem", { name: "Delete" }).click();
  await app.page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect
    .poll(() => cypher("MATCH (n {name: $anna}) RETURN n", { anna }))
    .toHaveLength(0);
  await expect.poll(() => app.counts()).toEqual({ nodes: 1, edges: 0 });

  // Labels, properties and the relationship all come back.
  await app.undoButton.click();
  await expect.poll(people).toHaveLength(1);
  await expect.poll(() => app.counts()).toEqual({ nodes: 2, edges: 1 });
});
