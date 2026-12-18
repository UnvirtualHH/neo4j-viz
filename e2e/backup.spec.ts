import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { expect, LABEL, PREFIX, test } from "./fixtures";

const anna = `${PREFIX}Anna`;

test.beforeEach(async ({ page, cypher }) => {
  // Without the save dialog the backup is downloaded, which Playwright
  // can catch.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await cypher(
    `CREATE (:${LABEL} {name: $anna, age: 30, score: 1.0, born: date('1990-05-01'),
                        home: point({latitude: 53.55, longitude: 9.99}), tags: ['a', 'b']})
       -[:KNOWS {since: datetime('2020-01-01T10:00:00[Europe/Berlin]')}]->
     (:${LABEL} {name: $ben})`,
    { anna, ben: `${PREFIX}Ben` }
  );
});

async function openWizard(page: Page) {
  await page.getByRole("button", { name: "Backup & restore" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

/** Backs up and returns the downloaded file's path. */
async function backUp(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Start backup" }).click();
  const file = await (await download).path();
  await expect(page.getByText(/^Saved: /)).toBeVisible();
  return file;
}

async function restore(page: Page, file: string) {
  await page.getByRole("tab", { name: "Restore" }).click();
  await page.getByTestId("backup-file").setInputFiles(file);
  await expect(page.getByTestId("backup-contents")).toBeVisible();
}

test("backs up chosen labels and adds them back", async ({ app, cypher }) => {
  const { page } = app;
  await openWizard(page);
  await page.getByText("Only nodes with certain labels").click();
  await page.getByRole("button", { name: LABEL, exact: true }).click();
  await expect(page.getByTestId("backup-counts")).toHaveText(
    "2 nodes, 1 relationships"
  );
  const file = await backUp(page);

  // The file: gzip, JSON Lines, values with their types.
  const lines = gunzipSync(await readFile(file))
    .toString()
    .trim()
    .split("\n");
  const records = lines.map((l) => JSON.parse(l));
  expect(records[0]).toMatchObject({
    type: "header",
    scope: { kind: "labels", labels: [LABEL] },
  });
  expect(records.at(-1)).toEqual({ type: "end", nodes: 2, relationships: 1 });
  const annaRecord = records.find((r) => r.properties?.name === anna);
  expect(annaRecord.properties).toMatchObject({
    age: 30,
    score: { $float: 1 },
    born: { $date: [1990, 5, 1] },
  });

  await cypher(`MATCH (n:${LABEL}) DETACH DELETE n`);
  await restore(page, file);
  await expect(page.getByTestId("backup-contents")).toHaveText(
    "2 nodes, 1 relationships, 0 schema entries"
  );
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByTestId("restore-done")).toHaveText(
    "Restored: 2 nodes, 1 relationships."
  );

  const [row] = await cypher<Record<string, string>>(
    `MATCH (a:${LABEL} {name: $anna})-[r:KNOWS]->(b:${LABEL})
     RETURN valueType(a.age) AS age, valueType(a.score) AS score,
            toString(a.born) AS born, a.home.srid AS srid, a.tags AS tags,
            toString(r.since) AS since, size(labels(a)) AS labels`,
    { anna }
  );
  expect(row).toMatchObject({
    age: "INTEGER NOT NULL",
    score: "FLOAT NOT NULL",
    born: "1990-05-01",
    tags: ["a", "b"],
    since: "2020-01-01T10:00:00+01:00[Europe/Berlin]",
  });
  expect(Number(row.srid)).toBe(4326);
  expect(Number(row.labels)).toBe(1);
});

test("backs up only what the graph shows", async ({ app }) => {
  const { page } = app;
  await app.run(`MATCH (a:${LABEL})-[r]->(b) RETURN a, r, b`, 2);
  await openWizard(page);
  await page.getByText("Only what the graph shows right now").click();
  await expect(page.getByTestId("backup-counts")).toHaveText(
    "2 nodes, 1 relationships"
  );
  const file = await backUp(page);
  const lines = gunzipSync(await readFile(file))
    .toString()
    .trim()
    .split("\n");
  const records = lines.map((l) => JSON.parse(l));
  expect(records[0].scope).toEqual({ kind: "view", labels: [LABEL] });
  expect(records.at(-1)).toEqual({ type: "end", nodes: 2, relationships: 1 });
});

test("shows the commands for a server backup", async ({ app }) => {
  const { page } = app;
  await openWizard(page);
  await page.getByRole("tab", { name: "Server backup" }).click();
  await expect(page.getByTestId("server-kind")).toContainText(
    "Detected: Neo4j"
  );
  await page.getByLabel("Installation").selectOption("service");
  await expect(
    page.getByText(
      "sudo -u neo4j neo4j-admin database dump neo4j --to-path=/var/backups/neo4j/"
    )
  ).toBeVisible();
});

// Replacing empties the whole database: only where it is a throwaway one,
// as in CI. Locally: E2E_ALLOW_WIPE=1 pnpm e2e against a test database.
test("replaces everything after confirmation", async ({ app, cypher }) => {
  test.skip(!process.env.E2E_ALLOW_WIPE, "empties the database");
  const { page } = app;
  await openWizard(page);
  const file = await backUp(page);
  await cypher(`CREATE (:${LABEL} {name: $junk})`, { junk: `${PREFIX}junk` });

  await restore(page, file);
  await page.getByText("Replace everything").click();
  const start = page.getByRole("button", { name: "Restore", exact: true });
  await expect(start).toBeDisabled();
  await page.getByLabel(/To confirm, type the name/).fill("neo4j");
  await start.click();
  await expect(page.getByTestId("restore-done")).toBeVisible({
    timeout: 30_000,
  });
  const names = await cypher<{ name: string }>(
    `MATCH (n:${LABEL}) RETURN n.name AS name ORDER BY name`
  );
  expect(names.map((r) => r.name)).toEqual([anna, `${PREFIX}Ben`]);
});
