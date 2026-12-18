import type { DbSchema, Neo4jFunction } from "@neo4j-cypher/language-support";
import { describe, expect, it } from "vitest";
import { lintSyntax } from "./cypherLint";
import { lintLayerHtml } from "./highlight";

const fn = (
  name: string,
  extra: Partial<Neo4jFunction> = {}
): Neo4jFunction => ({
  name,
  category: "",
  description: "",
  isBuiltIn: true,
  argumentDescription: [],
  returnDescription: "",
  signature: `${name}()`,
  aggregating: false,
  isDeprecated: false,
  ...extra,
});

const registry = {
  toLower: fn("toLower"),
  id: fn("id", { isDeprecated: true }),
};
const schema: DbSchema = {
  labels: ["Person", "City"],
  relationshipTypes: ["LIVES_IN"],
  propertyKeys: ["name"],
  functions: { "CYPHER 5": registry, "CYPHER 25": registry },
};

describe("lintSyntax", () => {
  it("finds nothing in a correct query", () => {
    expect(
      lintSyntax(
        "MATCH (p:Person)-[:LIVES_IN]->(c:City) RETURN toLower(p.name)",
        schema
      )
    ).toEqual([]);
    expect(lintSyntax("   ", schema)).toEqual([]);
  });

  it("accepts a final semicolon and several statements", () => {
    expect(
      lintSyntax(
        "MATCH (n) OPTIONAL MATCH (n)-[r]-(m) RETURN DISTINCT n, r, m;",
        schema
      )
    ).toEqual([]);
    expect(lintSyntax("MATCH (n) RETURN n;\n  ", schema)).toEqual([]);
    expect(lintSyntax("RETURN 1; RETURN 2;", schema)).toEqual([]);
    expect(lintSyntax("RETURN 1;\n// done", schema)).toEqual([]);
  });

  it("still finds an error in the second statement", () => {
    const marks = lintSyntax("RETURN 1; MATCH (n RETURN n", schema);
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ code: "unexpected", token: "RETURN" });
  });

  it("marks a syntax error with its place", () => {
    const [mark] = lintSyntax("MATCH (p:Person\nRETURN p", schema);
    expect(mark.severity).toBe("error");
    expect(mark.line).toBe(2);
    expect(mark).toMatchObject({ code: "unexpected", token: "RETURN" });
  });

  it("explains a misspelt keyword", () => {
    const [mark] = lintSyntax("MATC (n) RETURN n", schema);
    expect(mark.message).toMatch(/Expected/);
    expect(mark.start).toBe(0);
  });

  it("says when the query ends too early", () => {
    const query = "MATCH (n) RETURN";
    const marks = lintSyntax(query, schema);
    expect(marks).toHaveLength(1);
    expect(marks[0].severity).toBe("error");
    expect(marks[0].end).toBeLessThanOrEqual(query.length + 1);
  });

  it("warns about labels the database does not have", () => {
    const marks = lintSyntax("MATCH (p:Persn) RETURN p", schema);
    expect(marks).toHaveLength(1);
    expect(marks[0].severity).toBe("warning");
    const text = "MATCH (p:Persn) RETURN p".slice(marks[0].start, marks[0].end);
    expect(text).toContain("Persn");
  });

  it("knows the functions of the database", () => {
    const unknown = lintSyntax("RETURN tolowr('A')", schema);
    expect(unknown[0]?.severity).toBe("error");
    const deprecated = lintSyntax("MATCH (n) RETURN id(n)", schema);
    expect(deprecated[0]?.severity).toBe("warning");
  });

  it("does not report unknown functions without a function list", () => {
    expect(lintSyntax("RETURN whatever(1)", { labels: [] })).toEqual([]);
  });
});

describe("lintLayerHtml", () => {
  it("wraps the marked characters and escapes the rest", () => {
    expect(
      lintLayerHtml("a < b", [{ start: 2, end: 3, severity: "error" }])
    ).toBe('a <span class="lint-error">&lt;</span> b');
  });

  it("puts a blank at the end for a query that stops early", () => {
    expect(
      lintLayerHtml("RETURN", [{ start: 6, end: 6, severity: "error" }])
    ).toBe('RETURN<span class="lint-error"> </span>');
  });

  it("skips overlapping marks", () => {
    const html = lintLayerHtml("abcdef", [
      { start: 0, end: 4, severity: "error" },
      { start: 2, end: 5, severity: "warning" },
    ]);
    expect(html).toBe(
      '<span class="lint-error">abcd</span><span class="lint-warning">e</span>f'
    );
  });
});
