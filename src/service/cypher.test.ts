import neo4j from "neo4j-driver";
import { describe, expect, it } from "vitest";
import {
  buildPropertyPatch,
  createNodeQuery,
  createRelationshipQuery,
  interpolateQuery,
  isNeo4jNode,
  isNeo4jRelationship,
  mapRecords,
  quoteName,
  type RecordLike,
  retypeQuery,
  splitLabels,
  toTableValue,
  updateLabelsQuery,
} from "./cypher";

const id = { low: 0, high: 0 };

const node = (elementId: string, labels: string[], properties = {}) => ({
  elementId,
  labels,
  properties,
  identity: id,
});

const rel = (
  elementId: string,
  type: string,
  startNodeElementId = "a",
  endNodeElementId = "b",
  properties = {}
) => ({
  elementId,
  type,
  startNodeElementId,
  endNodeElementId,
  properties,
  identity: id,
});

function record(values: Record<string, unknown>): RecordLike {
  return {
    keys: Object.keys(values),
    get: (key) => values[String(key)],
  };
}

describe("interpolateQuery", () => {
  it("inserts parameters for the history view", () => {
    expect(
      interpolateQuery("MATCH (n {name: $name, age: $age}) RETURN n", {
        name: "Ada",
        age: 36,
      })
    ).toBe('MATCH (n {name: "Ada", age: 36}) RETURN n');
  });

  it("keeps unknown parameters", () => {
    expect(interpolateQuery("RETURN $x", {})).toBe("RETURN $x");
  });
});

describe("type guards", () => {
  it("tells nodes and relationships apart", () => {
    expect(isNeo4jNode(node("n1", ["A"]))).toBe(true);
    expect(isNeo4jRelationship(node("n1", ["A"]))).toBe(false);
    expect(isNeo4jRelationship(rel("r1", "KNOWS"))).toBe(true);
    expect(isNeo4jNode(rel("r1", "KNOWS"))).toBe(false);
    expect(isNeo4jNode(null)).toBe(false);
    expect(isNeo4jNode("x")).toBe(false);
  });
});

describe("mapRecords", () => {
  it("collects nodes and relationships from a row", () => {
    const a = node("a", ["Person"]);
    const b = node("b", ["Person", "Admin"]);
    const r = rel("r", "KNOWS");

    const result = mapRecords([record({ n: a, r, m: b })]);

    expect(result.isGraphLike).toBe(true);
    expect([...result.graph.nodes.keys()]).toEqual(["a", "b"]);
    expect(result.graph.rels.get("r")).toMatchObject({
      type: "KNOWS",
      startId: "a",
      endId: "b",
    });
    expect(result.nodeCount).toBe(2);
    expect(result.relationshipCount).toBe(1);
    expect(result.labelStats).toEqual({ Person: 2, Admin: 1 });
    expect(result.relTypeStats).toEqual({ KNOWS: 1 });
    expect(result.columns).toEqual(["n", "r", "m"]);
  });

  it("counts distinct nodes across rows", () => {
    const a = node("a", ["X"]);
    const result = mapRecords([record({ n: a }), record({ n: a })]);
    expect(result.graph.nodes.size).toBe(1);
    expect(result.nodeCount).toBe(1);
  });

  it("treats scalar results as a table", () => {
    const result = mapRecords([record({ name: "Ada", count: neo4j.int(42) })]);
    expect(result.isGraphLike).toBe(false);
    expect(result.graph.nodes.size).toBe(0);
    expect(result.tableRows).toEqual([{ name: "Ada", count: 42 }]);
  });

  it("converts integers inside lists and maps", () => {
    const result = mapRecords([
      record({ xs: [neo4j.int(1), { n: neo4j.int(2) }] }),
    ]);
    expect(result.tableRows).toEqual([{ xs: [1, { n: 2 }] }]);
  });

  it("finds nodes in paths, lists and maps (more than three columns)", () => {
    const a = node("a", ["A"]);
    const b = node("b", ["B"]);
    const c = node("c", ["C"]);
    const d = node("d", ["D"]);
    const ab = rel("ab", "R", "a", "b");
    const path = {
      start: a,
      end: b,
      segments: [{ start: a, relationship: ab, end: b }],
      length: 1,
    };
    const result = mapRecords([
      record({ p: path, list: [c], map: { inner: d }, x: 1 }),
    ]);
    expect([...result.graph.nodes.keys()].sort()).toEqual(["a", "b", "c", "d"]);
    expect(result.graph.rels.has("ab")).toBe(true);
  });

  it("handles empty results", () => {
    const result = mapRecords([]);
    expect(result.columns).toEqual([]);
    expect(result.isGraphLike).toBe(false);
  });
});

describe("buildPropertyPatch", () => {
  it("sets removed keys to null so SET += deletes them", () => {
    expect(buildPropertyPatch({ a: 1 }, ["b"])).toEqual({ a: 1, b: null });
  });

  it("keeps integers integers after editing", () => {
    const patch = buildPropertyPatch(
      { since: 1999, score: 1.5, name: "x" },
      [],
      { since: neo4j.int(2000), score: neo4j.int(1), name: "y" }
    );
    expect(neo4j.isInt(patch.since)).toBe(true);
    expect(String(patch.since)).toBe("1999");
    expect(patch.score).toBe(1.5);
    expect(patch.name).toBe("x");
  });

  it("keeps hostile property names as plain map keys", () => {
    const evil = "x = 1 DETACH DELETE n //";
    expect(buildPropertyPatch({ [evil]: "v" })).toEqual({ [evil]: "v" });
  });
});

describe("toTableValue", () => {
  it("writes geographic points as latitude/longitude", () => {
    const place = new neo4j.types.Point(neo4j.int(4326), 23.7, 38.1);
    expect(toTableValue(place)).toBe(
      "point({latitude: 38.1, longitude: 23.7})"
    );
  });

  it("writes cartesian 3D points with x/y/z", () => {
    const p = new neo4j.types.Point(neo4j.int(9157), 1, 2, 3);
    expect(toTableValue(p)).toBe("point({x: 1, y: 2, z: 3})");
  });

  it("writes dates in ISO format, also inside lists", () => {
    const d = new neo4j.types.Date(2024, 5, 1);
    expect(toTableValue([d])).toEqual(["2024-05-01"]);
  });
});

describe("creating nodes and relationships", () => {
  it("quotes names so any text stays a name", () => {
    expect(quoteName("Person")).toBe("`Person`");
    expect(quoteName("Has Space")).toBe("`Has Space`");
    expect(quoteName("x`) DETACH DELETE (n")).toBe("`x``) DETACH DELETE (n`");
  });

  it("splits label input", () => {
    expect(splitLabels(" Person, Author ")).toEqual(["Person", "Author"]);
    expect(splitLabels("Person:Author:Person")).toEqual(["Person", "Author"]);
    expect(splitLabels(" , ")).toEqual([]);
  });

  it("builds the queries with values as parameters", () => {
    expect(createNodeQuery(["City", "Port"])).toBe(
      "CREATE (n:`City`:`Port`) SET n = $props RETURN n"
    );
    const rel = createRelationshipQuery("LIVES_IN");
    expect(rel).toContain("CREATE (a)-[r:`LIVES_IN`]->(b)");
    expect(rel).toContain("elementId(a) = $startId");
    expect(rel).toContain("elementId(b) = $endId");
  });
});

describe("changing labels and types", () => {
  it("adds and removes labels with quoted names", () => {
    expect(updateLabelsQuery(["Port"], ["City", "Old Town"])).toBe(
      [
        "MATCH (n) WHERE elementId(n) = $id",
        "SET n:`Port`",
        "REMOVE n:`City`:`Old Town`",
        "RETURN n",
      ].join("\n")
    );
    expect(updateLabelsQuery([], ["City"])).not.toContain("SET");
  });

  it("retypes by copying and deleting in one query", () => {
    const q = retypeQuery("PERFORMED");
    expect(q).toContain("CREATE (a)-[r2:`PERFORMED`]->(b)");
    expect(q).toContain("SET r2 = $props");
    expect(q.indexOf("DELETE r")).toBeGreaterThan(q.indexOf("CREATE"));
  });
});
