/**
 * The backup file: JSON Lines, one record per line, optionally gzipped.
 *
 *   {"type":"header", ...}             where it came from, what it holds
 *   {"type":"schema", ...}             constraints and indexes, as Cypher
 *   {"type":"node", ...}               all nodes ...
 *   {"type":"relationship", ...}       ... then all relationships
 *   {"type":"end", ...}                written last: the file is complete
 *
 * Property values keep their exact Neo4j type. Plain JSON covers text,
 * booleans, whole numbers (integers) and fractional numbers (floats); the
 * rest is a one-key object, e.g. {"$date":[2024,5,1]}:
 *
 *   $int        integer beyond JavaScript's safe range, as text
 *   $float      float with a whole value (3.0), NaN or ±Infinity
 *   $date       [year, month, day]
 *   $localtime  [hour, minute, second, nanosecond]
 *   $time       [hour, minute, second, nanosecond, offsetSeconds]
 *   $localdatetime  [year, month, day, hour, minute, second, nanosecond]
 *   $datetime   [... like localdatetime, offsetSeconds | null, zone | null]
 *   $duration   [months, days, seconds, nanoseconds]
 *   $point      [srid, x, y] or [srid, x, y, z]
 *   $bytes      base64
 */
import neo4j from "neo4j-driver";

export const BACKUP_FORMAT = "neo4j-viz-backup";
export const BACKUP_VERSION = 1;

export type BackupScope =
  | { kind: "all" }
  | { kind: "labels"; labels: string[] }
  /** What the graph shows: these nodes and relationships, by element id. */
  | {
      kind: "view";
      nodes: string[];
      relationships: string[];
      /** The nodes' labels, for picking the schema. */
      labels: string[];
    };

/** The scope as the header keeps it: without the view's ids. */
export type HeaderScope =
  | { kind: "all" }
  | { kind: "labels"; labels: string[] }
  | { kind: "view"; labels: string[] };

export const headerScope = (scope: BackupScope): HeaderScope =>
  scope.kind === "view" ? { kind: "view", labels: scope.labels } : scope;

export type HeaderRecord = {
  type: "header";
  format: typeof BACKUP_FORMAT;
  version: number;
  created: string;
  source: { server: string | null; database: string | null };
  scope: HeaderScope;
  /** Counted before the export; the end record has what was written. */
  counts: { nodes: number; relationships: number };
};

export type SchemaRecord = {
  type: "schema";
  kind: "constraint" | "index";
  name: string;
  statement: string;
};

export type NodeRecord = {
  type: "node";
  id: string;
  labels: string[];
  properties: Record<string, unknown>;
};

export type RelationshipRecord = {
  type: "relationship";
  id: string;
  relType: string;
  start: string;
  end: string;
  properties: Record<string, unknown>;
};

export type EndRecord = {
  type: "end";
  nodes: number;
  relationships: number;
};

export type BackupRecord =
  HeaderRecord | SchemaRecord | NodeRecord | RelationshipRecord | EndRecord;

/** A value the file cannot hold (e.g. a type newer than this format). */
export class UnsupportedValueError extends Error {
  /** The property that holds it, once known. */
  key?: string;
  constructor(readonly value: unknown) {
    super(`Unsupported value: ${String(value)}`);
  }
}

const num = (v: unknown) => Number(v);

// ---------- encode ----------

export function encodeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (neo4j.isInt(value)) {
    return neo4j.integer.inSafeRange(value)
      ? value.toNumber()
      : { $int: value.toString() };
  }
  if (typeof value === "bigint") {
    return Number.isSafeInteger(Number(value))
      ? Number(value)
      : { $int: value.toString() };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { $float: String(value) };
    return Number.isInteger(value) ? { $float: value } : value;
  }
  if (Array.isArray(value)) return value.map(encodeValue);
  if (value instanceof Int8Array || value instanceof Uint8Array) {
    return { $bytes: toBase64(value) };
  }
  if (neo4j.isDate(value)) {
    return { $date: [num(value.year), num(value.month), num(value.day)] };
  }
  if (neo4j.isLocalTime(value)) {
    return {
      $localtime: [
        num(value.hour),
        num(value.minute),
        num(value.second),
        num(value.nanosecond),
      ],
    };
  }
  if (neo4j.isTime(value)) {
    return {
      $time: [
        num(value.hour),
        num(value.minute),
        num(value.second),
        num(value.nanosecond),
        num(value.timeZoneOffsetSeconds),
      ],
    };
  }
  if (neo4j.isLocalDateTime(value)) {
    return {
      $localdatetime: [
        num(value.year),
        num(value.month),
        num(value.day),
        num(value.hour),
        num(value.minute),
        num(value.second),
        num(value.nanosecond),
      ],
    };
  }
  if (neo4j.isDateTime(value)) {
    const zone = value.timeZoneId ?? null;
    return {
      $datetime: [
        num(value.year),
        num(value.month),
        num(value.day),
        num(value.hour),
        num(value.minute),
        num(value.second),
        num(value.nanosecond),
        // With a zone name the offset follows from it (and summer time).
        zone || value.timeZoneOffsetSeconds == null
          ? null
          : num(value.timeZoneOffsetSeconds),
        zone,
      ],
    };
  }
  if (neo4j.isDuration(value)) {
    return {
      $duration: [
        num(value.months),
        num(value.days),
        num(value.seconds),
        num(value.nanoseconds),
      ],
    };
  }
  if (neo4j.isPoint(value)) {
    const coords = [num(value.srid), value.x, value.y];
    if (value.z !== undefined) coords.push(value.z);
    return { $point: coords };
  }
  throw new UnsupportedValueError(value);
}

export function encodeProperties(
  properties: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    try {
      out[key] = encodeValue(value);
    } catch (err) {
      if (err instanceof UnsupportedValueError) err.key = key;
      throw err;
    }
  }
  return out;
}

// ---------- decode ----------

/** The file value back as what the driver sends: integers as Integer. */
export function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && Number.isInteger(value)) {
      return neo4j.int(value);
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(decodeValue);
  const [tag, raw] = Object.entries(value)[0] ?? [];
  const a = raw as number[];
  const int = (v: number) => neo4j.int(v);
  switch (tag) {
    case "$int":
      return neo4j.int(raw as string);
    case "$float":
      return typeof raw === "number" ? raw : Number(raw);
    case "$date":
      return new neo4j.types.Date(int(a[0]), int(a[1]), int(a[2]));
    case "$localtime":
      return new neo4j.types.LocalTime(
        int(a[0]),
        int(a[1]),
        int(a[2]),
        int(a[3])
      );
    case "$time":
      return new neo4j.types.Time(
        int(a[0]),
        int(a[1]),
        int(a[2]),
        int(a[3]),
        int(a[4])
      );
    case "$localdatetime":
      return new neo4j.types.LocalDateTime(
        int(a[0]),
        int(a[1]),
        int(a[2]),
        int(a[3]),
        int(a[4]),
        int(a[5]),
        int(a[6])
      );
    case "$datetime": {
      const [offset, zone] = [
        a[7] as number | null,
        (a as unknown[])[8] as string | null,
      ];
      return new neo4j.types.DateTime(
        int(a[0]),
        int(a[1]),
        int(a[2]),
        int(a[3]),
        int(a[4]),
        int(a[5]),
        int(a[6]),
        offset === null ? undefined : int(offset),
        zone
      );
    }
    case "$duration":
      return new neo4j.types.Duration(
        int(a[0]),
        int(a[1]),
        int(a[2]),
        int(a[3])
      );
    case "$point":
      return new neo4j.types.Point(int(a[0]), a[1], a[2], a[3]);
    case "$bytes":
      return fromBase64(raw as string);
    default:
      throw new UnsupportedValueError(value);
  }
}

export function decodeProperties(
  properties: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    out[key] = decodeValue(value);
  }
  return out;
}

// ---------- records ----------

/** Thrown for a line that is not a valid record. */
export class BackupFormatError extends Error {
  constructor(
    readonly line: number,
    message: string
  ) {
    super(`Line ${line}: ${message}`);
  }
}

export function parseRecord(text: string, line: number): BackupRecord {
  let record: unknown;
  try {
    record = JSON.parse(text);
  } catch {
    throw new BackupFormatError(line, "not valid JSON");
  }
  if (!record || typeof record !== "object" || !("type" in record)) {
    throw new BackupFormatError(line, "no record type");
  }
  const r = record as Record<string, unknown>;
  const isText = (v: unknown) => typeof v === "string";
  const isMap = (v: unknown) =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const ok = (() => {
    switch (r.type) {
      case "header":
        return r.format === BACKUP_FORMAT && typeof r.version === "number";
      case "schema":
        return isText(r.name) && isText(r.statement);
      case "node":
        return (
          isText(r.id) &&
          Array.isArray(r.labels) &&
          r.labels.every(isText) &&
          isMap(r.properties)
        );
      case "relationship":
        return (
          isText(r.id) &&
          isText(r.relType) &&
          isText(r.start) &&
          isText(r.end) &&
          isMap(r.properties)
        );
      case "end":
        return (
          typeof r.nodes === "number" && typeof r.relationships === "number"
        );
      default:
        return false;
    }
  })();
  if (!ok) {
    throw new BackupFormatError(line, `invalid "${String(r.type)}" record`);
  }
  if (r.type === "header" && (r.version as number) > BACKUP_VERSION) {
    throw new BackupFormatError(line, "made by a newer version of the app");
  }
  return record as BackupRecord;
}

// ---------- base64 ----------

function toBase64(bytes: Int8Array | Uint8Array): string {
  const u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = "";
  for (const b of u8) text += String.fromCharCode(b);
  return btoa(text);
}

function fromBase64(text: string): Int8Array {
  const raw = atob(text);
  const out = new Int8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// ---------- summary ----------

/** What a file holds, read without touching any database. */
export type BackupSummary = {
  header: HeaderRecord | null;
  nodes: number;
  relationships: number;
  labels: Record<string, number>;
  types: Record<string, number>;
  schema: SchemaRecord[];
  /** The end record was found and its counts match what came before. */
  complete: boolean;
};

export function emptySummary(): BackupSummary {
  return {
    header: null,
    nodes: 0,
    relationships: 0,
    labels: {},
    types: {},
    schema: [],
    complete: false,
  };
}

/** Adds one record to a summary (records arrive in file order). */
export function addToSummary(summary: BackupSummary, record: BackupRecord) {
  switch (record.type) {
    case "header":
      summary.header = record;
      break;
    case "schema":
      summary.schema.push(record);
      break;
    case "node":
      summary.nodes++;
      for (const label of record.labels) {
        summary.labels[label] = (summary.labels[label] ?? 0) + 1;
      }
      break;
    case "relationship":
      summary.relationships++;
      summary.types[record.relType] = (summary.types[record.relType] ?? 0) + 1;
      break;
    case "end":
      summary.complete =
        record.nodes === summary.nodes &&
        record.relationships === summary.relationships;
      break;
  }
}
