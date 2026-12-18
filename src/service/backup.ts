/**
 * Backup and restore over Bolt: works on every edition and on Aura,
 * because it needs nothing but Cypher. The file format is described in
 * src/utils/backup/format.ts.
 *
 * Restoring creates every node with an extra label and a temporary id
 * (RESTORE_LABEL / RESTORE_KEY, indexed), so relationships find their
 * ends quickly. Both are removed at the end. Until then they mark what
 * this restore added: a cancelled or failed restore can be taken back.
 */
import neo4j, { type Session } from "neo4j-driver";
import { openSession, serverInfo } from "../store/connection";
import {
  addToSummary,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupScope,
  type BackupSummary,
  decodeProperties,
  emptySummary,
  encodeProperties,
  headerScope,
  type NodeRecord,
  type RelationshipRecord,
  type SchemaRecord,
} from "../utils/backup/format";
import { type LineWriter, readRecords } from "../utils/backup/stream";
import { quoteName } from "./cypher";

export const RESTORE_LABEL = "__VizRestore";
export const RESTORE_KEY = "__vizRestoreId";
const RESTORE_INDEX = "__viz_restore";
const BATCH = 1000;

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CancelledError";
  }
}

const check = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new CancelledError();
};

const toNumber = (v: unknown) =>
  neo4j.isInt(v) ? v.toNumber() : Number(v ?? 0);

/** Neo4j version from the server agent, e.g. "Neo4j/5.26.0" → [5, 26]. */
export function serverVersion(agent: string | undefined): [number, number] {
  const match = agent?.match(/(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2])] : [5, 0];
}

/**
 * `CALL { … } IN TRANSACTIONS` for `n`, in the syntax the server wants:
 * the variable scope clause `CALL (n)` came with 5.23 and replaces the
 * older importing `WITH`, which newer Cypher versions drop.
 */
export function inBatches(body: string, agent?: string): string {
  const [major, minor] = serverVersion(agent);
  const scoped = major > 5 || (major === 5 && minor >= 23);
  return scoped
    ? `CALL (n) { ${body} } IN TRANSACTIONS OF 10000 ROWS`
    : `CALL { WITH n ${body} } IN TRANSACTIONS OF 10000 ROWS`;
}

const hasLabel = (variable: string) =>
  `any(l IN labels(${variable}) WHERE l IN $labels)`;

/** The MATCH clauses for the nodes and relationships of a scope. */
function scopeMatch(scope: BackupScope) {
  switch (scope.kind) {
    case "all":
      return { nodes: "MATCH (n)", rels: "MATCH (a)-[r]->(b)", params: {} };
    case "labels":
      return {
        nodes: `MATCH (n) WHERE ${hasLabel("n")}`,
        rels: `MATCH (a)-[r]->(b) WHERE ${hasLabel("a")} AND ${hasLabel("b")}`,
        params: { labels: scope.labels },
      };
    case "view":
      return {
        nodes: "MATCH (n) WHERE elementId(n) IN $nodes",
        rels: "MATCH (a)-[r]->(b) WHERE elementId(r) IN $relationships",
        params: { nodes: scope.nodes, relationships: scope.relationships },
      };
  }
}

// ---------- overview ----------

export type GraphCounts = { nodes: number; relationships: number };

async function countWith(
  session: Session,
  scope: BackupScope
): Promise<GraphCounts> {
  const match = scopeMatch(scope);
  const n = await session.run(
    `${match.nodes} RETURN count(n) AS c`,
    match.params
  );
  const r = await session.run(
    `${match.rels} RETURN count(r) AS c`,
    match.params
  );
  return {
    nodes: toNumber(n.records[0]?.get("c")),
    relationships: toNumber(r.records[0]?.get("c")),
  };
}

/** How many nodes and relationships a backup with this scope would hold. */
export async function countGraph(scope: BackupScope): Promise<GraphCounts> {
  const session = openSession("READ");
  try {
    return await countWith(session, scope);
  } finally {
    await session.close();
  }
}

type SchemaRow = {
  name: string;
  entityType: string;
  labelsOrTypes: string[] | null;
  statement: string;
};

async function schemaRows(session: Session) {
  const constraints = await session.run(
    "SHOW CONSTRAINTS YIELD name, entityType, labelsOrTypes, createStatement"
  );
  const indexes = await session.run(
    `SHOW INDEXES YIELD name, type, entityType, labelsOrTypes, owningConstraint, createStatement
     WHERE type <> 'LOOKUP' AND owningConstraint IS NULL`
  );
  const rows = (records: typeof constraints.records): SchemaRow[] =>
    records
      .map((r) => ({
        name: r.get("name") as string,
        entityType: r.get("entityType") as string,
        labelsOrTypes: r.get("labelsOrTypes") as string[] | null,
        statement: r.get("createStatement") as string,
      }))
      .filter((r) => !r.name.startsWith("__viz"));
  return {
    constraints: rows(constraints.records),
    indexes: rows(indexes.records),
  };
}

/** Constraints and indexes as statements, those of the scope only. */
async function readSchema(
  session: Session,
  scope: BackupScope
): Promise<SchemaRecord[]> {
  const { constraints, indexes } = await schemaRows(session);
  const inScope = (row: SchemaRow) =>
    scope.kind === "all" ||
    (row.entityType === "NODE" &&
      (row.labelsOrTypes ?? []).some((l) => scope.labels.includes(l)));
  const record =
    (kind: SchemaRecord["kind"]) =>
    (row: SchemaRow): SchemaRecord => ({
      type: "schema",
      kind,
      name: row.name,
      statement: row.statement,
    });
  return [
    ...constraints.filter(inScope).map(record("constraint")),
    ...indexes.filter(inScope).map(record("index")),
  ];
}

export type ServerKind = {
  version: string;
  edition: "community" | "enterprise";
};

/** Version and edition, for the server-backup commands. */
export async function serverKind(): Promise<ServerKind> {
  const session = openSession("READ");
  try {
    const result = await session.run(
      "CALL dbms.components() YIELD versions, edition RETURN versions[0] AS version, edition"
    );
    const record = result.records[0];
    return {
      version: String(record?.get("version") ?? ""),
      edition:
        String(record?.get("edition") ?? "").toLowerCase() === "enterprise"
          ? "enterprise"
          : "community",
    };
  } finally {
    await session.close();
  }
}

// ---------- export ----------

export type ExportProgress = {
  phase: "schema" | "nodes" | "relationships";
  nodes: number;
  relationships: number;
  total: GraphCounts;
};

export type ExportResult = GraphCounts & { schema: number };

/**
 * Writes the database (or the scope) to `writer` and closes it. Nodes and
 * relationships are read in one transaction, streamed record by record.
 */
export async function exportBackup(
  writer: LineWriter,
  options: {
    scope: BackupScope;
    database: string | null;
    signal?: AbortSignal;
    onProgress?: (progress: ExportProgress) => void;
  }
): Promise<ExportResult> {
  const { scope, signal, onProgress } = options;
  const session = openSession("READ");
  const done = { nodes: 0, relationships: 0 };
  try {
    const total = await countWith(session, scope);
    const report = (phase: ExportProgress["phase"]) =>
      onProgress?.({ phase, ...done, total });
    report("schema");
    await writer.write({
      type: "header",
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      created: new Date().toISOString(),
      source: {
        server: serverInfo()?.agent ?? null,
        database: options.database,
      },
      scope: headerScope(scope),
      counts: total,
    });
    const schema = await readSchema(session, scope);
    for (const record of schema) await writer.write(record);

    const match = scopeMatch(scope);
    const tx = session.beginTransaction();
    try {
      report("nodes");
      const nodes = tx.run(
        `${match.nodes}
         RETURN elementId(n) AS id, labels(n) AS labels, properties(n) AS props`,
        match.params
      );
      for await (const r of nodes) {
        check(signal);
        await writer.write({
          type: "node",
          id: r.get("id"),
          labels: r.get("labels"),
          properties: encodeProperties(r.get("props")),
        });
        if (++done.nodes % 500 === 0) report("nodes");
      }
      report("relationships");
      const rels = tx.run(
        `${match.rels}
         RETURN elementId(r) AS id, type(r) AS type, elementId(a) AS start,
                elementId(b) AS end, properties(r) AS props`,
        match.params
      );
      for await (const r of rels) {
        check(signal);
        await writer.write({
          type: "relationship",
          id: r.get("id"),
          relType: r.get("type"),
          start: r.get("start"),
          end: r.get("end"),
          properties: encodeProperties(r.get("props")),
        });
        if (++done.relationships % 500 === 0) report("relationships");
      }
    } finally {
      if (tx.isOpen()) await tx.rollback();
    }
    report("relationships");
    await writer.write({ type: "end", ...done });
    await writer.close();
    return { ...done, schema: schema.length };
  } catch (err) {
    await writer.abort(err);
    throw err;
  } finally {
    await session.close();
  }
}

// ---------- reading a file ----------

/** Reads the whole file once to check it and show what it holds. */
export async function scanBackup(
  file: Blob,
  options: { signal?: AbortSignal; onBytes?: (read: number) => void } = {}
): Promise<BackupSummary> {
  const summary = emptySummary();
  for await (const record of readRecords(file, options.onBytes)) {
    check(options.signal);
    addToSummary(summary, record);
  }
  return summary;
}

// ---------- restore ----------

export type ImportMode = "add" | "replace";

export type ImportProgress = {
  phase:
    | "clearing"
    | "preparing"
    | "nodes"
    | "relationships"
    | "finishing"
    | "indexes";
  nodes: number;
  relationships: number;
  /** Bytes of the file read so far. */
  read: number;
};

export type SchemaProblem = {
  name: string;
  statement: string;
  message: string;
};

export type ImportReport = {
  nodes: number;
  relationships: number;
  /** Relationships left out because an end node is not in the file. */
  missingEnds: number;
  schemaCreated: number;
  /** Already there under the same name. */
  schemaSkipped: string[];
  schemaFailed: SchemaProblem[];
};

/**
 * Restores a backup file into the current database. "replace" first
 * removes all data, constraints and indexes; "add" creates everything
 * from the file next to what is there.
 */
export async function importBackup(
  file: Blob,
  options: {
    mode: ImportMode;
    signal?: AbortSignal;
    onProgress?: (progress: ImportProgress) => void;
  }
): Promise<ImportReport> {
  const { mode, signal, onProgress } = options;
  const agent = serverInfo()?.agent;
  const session = openSession("WRITE");
  const report: ImportReport = {
    nodes: 0,
    relationships: 0,
    missingEnds: 0,
    schemaCreated: 0,
    schemaSkipped: [],
    schemaFailed: [],
  };
  let read = 0;
  const progress = (phase: ImportProgress["phase"]) =>
    onProgress?.({
      phase,
      nodes: report.nodes,
      relationships: report.relationships,
      read,
    });

  const label = quoteName(RESTORE_LABEL);
  const key = quoteName(RESTORE_KEY);

  try {
    if (mode === "replace") {
      progress("clearing");
      await dropSchema(session);
      await session.run(`MATCH (n) ${inBatches("DETACH DELETE n", agent)}`);
    }
    check(signal);

    progress("preparing");
    await session.run(
      `CREATE INDEX ${quoteName(RESTORE_INDEX)} IF NOT EXISTS
       FOR (n:${label}) ON (n.${key})`
    );
    await session.run("CALL db.awaitIndexes(300)");
    const { constraints, indexes } = await schemaRows(session);
    const existing = new Set([...constraints, ...indexes].map((r) => r.name));

    const createSchema = async (record: SchemaRecord) => {
      if (existing.has(record.name)) {
        report.schemaSkipped.push(record.name);
        return;
      }
      try {
        await session.run(record.statement);
        existing.add(record.name);
        report.schemaCreated++;
      } catch (err) {
        report.schemaFailed.push({
          name: record.name,
          statement: record.statement,
          message: (err as Error).message,
        });
      }
    };

    let nodes: NodeRecord[] = [];
    let rels: RelationshipRecord[] = [];
    const laterIndexes: SchemaRecord[] = [];

    const flushNodes = async () => {
      if (!nodes.length) return;
      const batch = nodes;
      nodes = [];
      const groups = groupBy(batch, (n) => n.labels.join("\u0000"));
      await session.executeWrite(async (tx) => {
        for (const group of groups.values()) {
          const names = [RESTORE_LABEL, ...group[0].labels]
            .map((l) => `:${quoteName(l)}`)
            .join("");
          await tx.run(
            `UNWIND $rows AS row
             CREATE (n${names} {${key}: row.id})
             SET n += row.properties`,
            {
              rows: group.map((n) => ({
                id: n.id,
                properties: decodeProperties(n.properties),
              })),
            }
          );
        }
      });
      report.nodes += batch.length;
      progress("nodes");
    };

    const flushRels = async () => {
      if (!rels.length) return;
      const batch = rels;
      rels = [];
      const groups = groupBy(batch, (r) => r.relType);
      const created = await session.executeWrite(async (tx) => {
        let count = 0;
        for (const [type, group] of groups) {
          const result = await tx.run(
            `UNWIND $rows AS row
             MATCH (a:${label} {${key}: row.start})
             MATCH (b:${label} {${key}: row.end})
             CREATE (a)-[r:${quoteName(type)}]->(b)
             SET r = row.properties
             RETURN count(r) AS created`,
            {
              rows: group.map((r) => ({
                start: r.start,
                end: r.end,
                properties: decodeProperties(r.properties),
              })),
            }
          );
          count += toNumber(result.records[0]?.get("created"));
        }
        return count;
      });
      report.relationships += created;
      report.missingEnds += batch.length - created;
      progress("relationships");
    };

    for await (const record of readRecords(file, (n) => (read = n))) {
      check(signal);
      switch (record.type) {
        case "schema":
          // Constraints before the data, as Neo4j recommends; indexes
          // after it, which is faster than keeping them up to date.
          if (record.kind === "constraint") await createSchema(record);
          else laterIndexes.push(record);
          break;
        case "node":
          nodes.push(record);
          if (nodes.length >= BATCH) await flushNodes();
          break;
        case "relationship":
          await flushNodes();
          rels.push(record);
          if (rels.length >= BATCH) await flushRels();
          break;
      }
    }
    await flushNodes();
    await flushRels();
    check(signal);

    progress("finishing");
    await session.run(
      `MATCH (n:${label}) ${inBatches(`REMOVE n:${label}, n.${key}`, agent)}`
    );
    await session.run(`DROP INDEX ${quoteName(RESTORE_INDEX)} IF EXISTS`);

    progress("indexes");
    for (const record of laterIndexes) await createSchema(record);
    await session.run("CALL db.awaitIndexes(300)");
    return report;
  } finally {
    await session.close();
  }
}

/** Removes all constraints and indexes but the built-in lookup indexes. */
async function dropSchema(session: Session) {
  const { constraints, indexes } = await schemaRows(session);
  for (const { name } of constraints) {
    await session.run(`DROP CONSTRAINT ${quoteName(name)} IF EXISTS`);
  }
  for (const { name } of indexes) {
    await session.run(`DROP INDEX ${quoteName(name)} IF EXISTS`);
  }
}

/** Nodes left behind by a restore that did not finish. */
export async function countLeftovers(): Promise<number> {
  const session = openSession("READ");
  try {
    const result = await session.run(
      `MATCH (n:${quoteName(RESTORE_LABEL)}) RETURN count(n) AS c`
    );
    return toNumber(result.records[0]?.get("c"));
  } finally {
    await session.close();
  }
}

/** Takes back an unfinished restore: deletes what it added. */
export async function removeLeftovers(): Promise<void> {
  const session = openSession("WRITE");
  try {
    await session.run(
      `MATCH (n:${quoteName(RESTORE_LABEL)}) ${inBatches("DETACH DELETE n", serverInfo()?.agent)}`
    );
    await session.run(`DROP INDEX ${quoteName(RESTORE_INDEX)} IF EXISTS`);
  } finally {
    await session.close();
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}
