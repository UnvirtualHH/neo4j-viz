import { expect, LABEL, test } from "./fixtures";

test.beforeEach(async ({ page, cypher }) => {
  // Without the save dialog the backup is downloaded, which Playwright
  // can catch.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await cypher(`UNWIND range(1, 40) AS i CREATE (:${LABEL} {i: i})`);
});

test("asks before a large delete and runs only when told", async ({
  app,
  cypher,
}) => {
  const { page } = app;
  const left = async () =>
    Number(
      (
        await cypher<{ c: number }>(`MATCH (n:${LABEL}) RETURN count(n) AS c`)
      )[0].c
    );
  const run = async () => {
    await page.keyboard.press("Escape"); // closes suggestions
    await app.editor.press("ControlOrMeta+Enter");
  };

  await app.type(`MATCH (n:${LABEL}) DETACH DELETE n`);
  await run();
  const dialog = page.getByRole("alertdialog");
  await expect(page.getByTestId("risk-what")).toHaveText(
    "This query is expected to delete about 40 nodes or relationships."
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await left()).toBe(40);

  await run();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Back up and run" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^neo4j-.+\.jsonl\.gz$/);
  await expect.poll(left).toBe(0);
  await expect(dialog).toBeHidden();
});

test("lets small changes through without asking", async ({ app, cypher }) => {
  const { page } = app;
  await app.type(`MATCH (n:${LABEL} {i: 1}) SET n.seen = true`);
  await page.keyboard.press("Escape");
  await app.editor.press("ControlOrMeta+Enter");
  await expect
    .poll(async () =>
      Number(
        (
          await cypher<{ c: number }>(
            `MATCH (n:${LABEL}) WHERE n.seen RETURN count(n) AS c`
          )
        )[0].c
      )
    )
    .toBe(1);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});
