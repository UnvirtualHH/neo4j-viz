import { expect, test } from "./fixtures";

test("marks a syntax error while typing", async ({ app }) => {
  await app.type("MATCH (n:Person\nRETURN n");
  const problems = app.page.locator(".editor-problems");
  await expect(problems).toContainText("Line 2, column 1");
  await expect(problems).toContainText("RETURN");
  await expect(app.page.locator(".lint-layer .lint-error")).toHaveCount(1);

  await app.type("MATCH (n:Person)\nRETURN n;");
  await expect(problems).toBeHidden();
});

test("shows the parameters of a function", async ({ app }) => {
  await app.type("RETURN substring('abc', ");
  const hint = app.page.locator(".editor-signature");
  await expect(hint).toContainText("substring(");
  await expect(hint.locator("strong")).toContainText("start");
});

test("formats a query and Ctrl+Z restores it", async ({ app }) => {
  const raw = "match (p:Person) where p.age > 30 return p.name order by p.name";
  await app.type(raw);
  await app.page.getByTitle("Format query (Shift+Alt+F)").click();
  await expect(app.editor).toHaveValue(
    "MATCH (p:Person)\nWHERE p.age > 30\nRETURN p.name\nORDER BY p.name"
  );

  await app.editor.press("ControlOrMeta+Z");
  await expect(app.editor).toHaveValue(raw);

  await app.editor.press("Shift+Alt+F");
  await expect(app.editor).toHaveValue(/^MATCH \(p:Person\)\nWHERE/);
});
