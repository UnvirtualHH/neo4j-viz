import type {
  DbSchema as EditorSchema,
  Neo4jFunction,
  Neo4jProcedure,
} from "@neo4j-cypher/language-support";
import neo4j from "neo4j-driver";
import {
  collectGraph,
  countBy,
  emptyGraph,
  type GraphData,
  type GraphNode,
  type GraphRel,
  isNodeLike,
  isRelLike,
} from "../graph/model";
import { openSession } from "../store/connection";
import { addQueryToHistory } from "../store/history";
import type { CypherQueryResult } from "../types/graphdata";
import type { DbSchema } from "../types/schema";
import {
  mayChange,
  type PlanNode,
  planRisk,
  type QueryRisk,
} from "../utils/queryRisk";

// ========== Utils ==========

type Params = Record<string, unknown>;

/** Minimal shape of a driver record, so the mapping can be tested without a database. */
export type RecordLike = {
  keys: readonly PropertyKey[];
  get(key: PropertyKey): unknown;
};

export function interpolateQuery(query: string, params: Params): string {
  return query.replace(/\$([a-zA-Z0-9_]+)/g, (_, key) => {
    const value = params[key];
    if (value === undefined) return `$${key}`;
    if (typeof value === "string") return `"${value}"`;
    if (typeof value === "number" || typeof value === "boolean")
      return String(value);
    return JSON.stringify(value);
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const isNeo4jNode = isNodeLike;
export const isNeo4jRelationship = isRelLike;

/** Integers become numbers (or strings if too big), also inside lists and maps. */
/**
 * Writes a spatial point the way Cypher would, so it can be read and copied
 * back into a query: geographic points (WGS-84) as latitude/longitude.
 */
function formatPoint(point: {
  srid: unknown;
  x: number;
  y: number;
  z?: number;
}): string {
  const srid = neo4j.isInt(point.srid)
    ? point.srid.toNumber()
    : Number(point.srid);
  const geographic = srid === 4326 || srid === 4979;
  const parts = geographic
    ? [`latitude: ${point.y}`, `longitude: ${point.x}`]
    : [`x: ${point.x}`, `y: ${point.y}`];
  if (point.z !== undefined)
    parts.push(`${geographic ? "height" : "z"}: ${point.z}`);
  return `point({${parts.join(", ")}})`;
}

export function toTableValue(value: unknown): unknown {
  if (neo4j.isPoint(value)) return formatPoint(value);
  // Dates, times and durations print themselves in ISO 8601.
  if (
    neo4j.isDate(value) ||
    neo4j.isDateTime(value) ||
    neo4j.isLocalDateTime(value) ||
    neo4j.isLocalTime(value) ||
    neo4j.isTime(value) ||
    neo4j.isDuration(value)
  ) {
    return value.toString();
  }
  if (neo4j.isInt(value)) {
    return neo4j.integer.inSafeRange(value)
      ? value.toNumber()
      : value.toString();
  }
  if (Array.isArray(value)) return value.map(toTableValue);
  if (isObject(value) && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, toTableValue(v)])
    );
  }
  return value;
}

/** Turns driver records into a graph, table rows and statistics. Pure: no I/O. */
export function mapRecords(
  records: readonly RecordLike[]
): Omit<CypherQueryResult, "executionTimeMs"> {
  const columns = records[0]?.keys.slice() ?? [];

  const tableRows = records.map((record) => {
    const row: Record<string, unknown> = {};
    for (const key of record.keys) {
      row[String(key)] = toTableValue(record.get(key));
    }
    return row;
  });

  const graph = emptyGraph();
  for (const record of records) {
    collectGraph(
      record.keys.map((key) => record.get(key)),
      graph
    );
  }

  return {
    graph,
    columns,
    tableRows,
    isGraphLike: graph.nodes.size > 0,
    nodeCount: graph.nodes.size,
    relationshipCount: graph.rels.size,
    labelStats: countBy(graph.nodes.values(), (n) => n.labels),
    relTypeStats: countBy(graph.rels.values(), (r) => [r.type]),
  };
}

// ========== Query ==========

type RunOptions = {
  /** Store the query in the user's history. Off for internal queries. */
  recordHistory?: boolean;
};

export async function runCypherQuery(
  query: string,
  parameters: Params = {},
  { recordHistory = true }: RunOptions = {}
): Promise<CypherQueryResult> {
  const session = openSession();
  if (recordHistory) addQueryToHistory(interpolateQuery(query, parameters));

  try {
    const result = await session.run(query, parameters);

    const executionTimeMs =
      (result.summary.resultAvailableAfter?.toNumber?.() ?? 0) +
      (result.summary.resultConsumedAfter?.toNumber?.() ?? 0);

    return { ...mapRecords(result.records), executionTimeMs };
  } finally {
    await session.close();
  }
}

/**
 * What a query would delete or change, from its plan; null when it only
 * reads or adds, or when the plan cannot be had (running the query then
 * shows the error as usual).
 */
export async function assessQuery(query: string): Promise<QueryRisk | null> {
  if (!mayChange(query)) return null;
  // EXPLAIN runs nothing. PROFILE runs the query, so it is asked about
  // like the query itself; a query already under EXPLAIN is harmless.
  const body = query.replace(/^\s*PROFILE\b/i, "");
  if (/^\s*EXPLAIN\b/i.test(body)) return null;
  const session = openSession();
  try {
    const result = await session.run(`EXPLAIN ${body}`);
    const plan = result.summary.plan;
    return plan ? planRisk(plan as PlanNode) : null;
  } catch {
    return null;
  } finally {
    await session.close();
  }
}

// ========== Schema ==========

type EditorMethods = Pick<EditorSchema, "functions" | "procedures">;

/**
 * The functions and procedures of the database, as the editor's Cypher
 * support wants them: for parameter hints and to flag unknown names.
 * The same list serves both Cypher versions the package knows.
 */
export async function getCypherMethods(): Promise<EditorMethods> {
  const session = openSession();
  try {
    return await session.executeRead(async (tx) => {
      const [fnResult, procResult] = await Promise.all([
        tx.run(
          "SHOW FUNCTIONS YIELD name, category, description, isBuiltIn, argumentDescription, returnDescription, signature, aggregating, isDeprecated"
        ),
        tx.run(
          "SHOW PROCEDURES YIELD name, description, mode, worksOnSystem, argumentDescription, returnDescription, signature, admin, option"
        ),
      ]);
      // Overloads (substring with and without length) share a name; the
      // last one listed, usually the longest, wins.
      const functions: Record<string, Neo4jFunction> = {};
      for (const r of fnResult.records) {
        const f = r.toObject() as Neo4jFunction;
        functions[f.name] = f;
      }
      const procedures: Record<string, Neo4jProcedure> = {};
      for (const r of procResult.records) {
        const p = r.toObject() as Neo4jProcedure;
        procedures[p.name] = p;
      }
      return {
        functions: { "CYPHER 5": functions, "CYPHER 25": functions },
        procedures: { "CYPHER 5": procedures, "CYPHER 25": procedures },
      };
    });
  } finally {
    await session.close();
  }
}

export async function getFullSchema(): Promise<DbSchema> {
  const session = openSession();
  try {
    return await session.executeRead(async (tx) => {
      const [labelsResult, relsResult, propsResult] = await Promise.all([
        tx.run("CALL db.labels()"),
        tx.run("CALL db.relationshipTypes()"),
        tx.run("CALL db.propertyKeys()"),
      ]);
      return {
        labels: labelsResult.records.map((r) => r.get(0)),
        relationshipTypes: relsResult.records.map((r) => r.get(0)),
        propertyKeys: propsResult.records.map((r) => r.get(0)),
      };
    });
  } finally {
    await session.close();
  }
}

// ========== CRUD ==========

/**
 * Builds the parameter map for `SET n += $props`. Keys to remove are set to
 * null, which removes the property. Property names travel as map keys inside
 * a parameter, never as query text, so user input cannot inject Cypher.
 *
 * JavaScript has one number type, so an edited integer would come back as a
 * float. Where the stored value was an integer and the new one is whole, it
 * is sent as an integer again.
 */
export function buildPropertyPatch(
  updates: Params,
  toRemove: readonly string[] = [],
  original: Params = {}
): Params {
  const patch: Params = {};
  for (const [key, value] of Object.entries(updates)) {
    patch[key] =
      neo4j.isInt(original[key]) &&
      typeof value === "number" &&
      Number.isInteger(value)
        ? neo4j.int(value)
        : value;
  }
  for (const key of toRemove) patch[key] = null;
  return patch;
}

export async function updateNodeProperties(
  elementId: string,
  updates: Params,
  toRemove: string[] = [],
  original: Params = {}
) {
  const props = buildPropertyPatch(updates, toRemove, original);
  if (Object.keys(props).length === 0) return;

  return runCypherQuery(
    "MATCH (n) WHERE elementId(n) = $elementId SET n += $props",
    { elementId, props },
    { recordHistory: false }
  );
}

export async function updateRelationshipProperties(
  elementId: string,
  updates: Params,
  toRemove: string[] = [],
  original: Params = {}
) {
  const props = buildPropertyPatch(updates, toRemove, original);
  if (Object.keys(props).length === 0) return;

  return runCypherQuery(
    "MATCH ()-[r]->() WHERE elementId(r) = $elementId SET r += $props",
    { elementId, props },
    { recordHistory: false }
  );
}

/** Direct neighbours of a node, for "expand" on double click. */
export async function getNeighbours(
  elementId: string,
  limit = 100
): Promise<GraphData> {
  const result = await runCypherQuery(
    "MATCH (n)-[r]-(m) WHERE elementId(n) = $elementId RETURN n, r, m LIMIT $limit",
    { elementId, limit: neo4j.int(limit) },
    { recordHistory: false }
  );
  return result.graph;
}

export async function deleteByElementId(
  type: "node" | "relationship" | undefined,
  elementId: string
): Promise<void> {
  if (!type) throw new Error("Element type is undefined");
  const query =
    type === "node"
      ? "MATCH (n) WHERE elementId(n) = $id DETACH DELETE n"
      : "MATCH ()-[r]->() WHERE elementId(r) = $id DELETE r";
  await runCypherQuery(query, { id: elementId }, { recordHistory: false });
}

// ========== Create ==========

/**
 * A label or relationship type as a quoted Cypher name. Backticks inside
 * are doubled, so any text is safe to put into a query: labels and types
 * cannot be passed as parameters in every Neo4j version.
 */
export function quoteName(name: string): string {
  return `\`${name.replaceAll("`", "``")}\``;
}

/** "Person, Author" or "Person:Author" → ["Person", "Author"], without blanks and repeats. */
export function splitLabels(text: string): string[] {
  const labels = text
    .split(/[,:]/)
    .map((label) => label.trim())
    .filter(Boolean);
  return [...new Set(labels)];
}

export function createNodeQuery(labels: readonly string[]): string {
  const names = labels.map((label) => `:${quoteName(label)}`).join("");
  return `CREATE (n${names}) SET n = $props RETURN n`;
}

export function createRelationshipQuery(type: string): string {
  return [
    "MATCH (a) WHERE elementId(a) = $startId",
    "MATCH (b) WHERE elementId(b) = $endId",
    `CREATE (a)-[r:${quoteName(type)}]->(b)`,
    "SET r = $props",
    "RETURN a, r, b",
  ].join("\n");
}

/** Creates a node and returns it as the graph shows it. */
export async function createNode(
  labels: readonly string[],
  props: Params = {}
): Promise<GraphNode> {
  const result = await runCypherQuery(
    createNodeQuery(labels),
    { props },
    { recordHistory: false }
  );
  const node = [...result.graph.nodes.values()][0];
  if (!node) throw new Error("Node was not created");
  return node;
}

/** Creates a relationship between two existing nodes. */
export async function createRelationship(
  startId: string,
  endId: string,
  type: string,
  props: Params = {}
): Promise<GraphRel> {
  if (!type.trim()) throw new Error("A relationship needs a type");
  const result = await runCypherQuery(
    createRelationshipQuery(type.trim()),
    { startId, endId, props },
    { recordHistory: false }
  );
  const rel = [...result.graph.rels.values()][0];
  if (!rel) throw new Error("Relationship was not created");
  return rel;
}

// ========== Labels, types and undo ==========

export function updateLabelsQuery(
  add: readonly string[],
  remove: readonly string[]
): string {
  const lines = ["MATCH (n) WHERE elementId(n) = $id"];
  if (add.length)
    lines.push(`SET n${add.map((l) => `:${quoteName(l)}`).join("")}`);
  if (remove.length)
    lines.push(`REMOVE n${remove.map((l) => `:${quoteName(l)}`).join("")}`);
  lines.push("RETURN n");
  return lines.join("\n");
}

/** Adds and removes labels of a node. */
export async function updateNodeLabels(
  elementId: string,
  add: readonly string[],
  remove: readonly string[]
): Promise<void> {
  if (!add.length && !remove.length) return;
  await runCypherQuery(
    updateLabelsQuery(add, remove),
    { id: elementId },
    { recordHistory: false }
  );
}

export function retypeQuery(type: string): string {
  return [
    "MATCH (a)-[r]->(b) WHERE elementId(r) = $id",
    `CREATE (a)-[r2:${quoteName(type)}]->(b)`,
    "SET r2 = $props",
    "DELETE r",
    "RETURN a, r2, b",
  ].join("\n");
}

/**
 * Gives a relationship another type. Neo4j cannot rename a type, so this
 * creates a copy with the new type and `props` between the same nodes and
 * deletes the old one, in one query. The copy has a new id.
 */
export async function retypeRelationship(
  elementId: string,
  type: string,
  props: Params
): Promise<GraphRel> {
  const result = await runCypherQuery(
    retypeQuery(type),
    { id: elementId, props },
    { recordHistory: false }
  );
  const rel = [...result.graph.rels.values()][0];
  if (!rel) throw new Error("Relationship was not changed");
  return rel;
}

/** All relationships of a node in the database (to restore them after deleting it). */
export async function getRelationshipsOf(
  elementId: string
): Promise<GraphRel[]> {
  const result = await runCypherQuery(
    "MATCH (n)-[r]-(m) WHERE elementId(n) = $id RETURN n, r, m",
    { id: elementId },
    { recordHistory: false }
  );
  return [...result.graph.rels.values()];
}
