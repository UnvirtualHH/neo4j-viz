import neo4j from "neo4j-driver";
import type { Neo4jValueType } from "../types/neo4jvalues";

/**
 * Types a new property can have. Maps are left out: Neo4j stores only
 * simple values and lists of them as properties.
 */
export type SelectableType = Exclude<
  Neo4jValueType,
  "null" | "id" | "elementId" | "any" | "map"
>;

export type ParsedValue = { ok: true; value: unknown } | { ok: false };

const fail: ParsedValue = { ok: false };
const ok = (value: unknown): ParsedValue => ({ ok: true, value });

const INTEGER = /^[-+]?\d+$/;
const DATE = /^(-?\d{4,})-(\d{2})-(\d{2})$/;
// "14:30", "14:30:15" or "14:30:15.250", as time inputs send them.
const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
const DURATION =
  /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d{1,9})?)S)?)?$/;

type Clock = { hour: number; minute: number; second: number; nano: number };

function parseClock(text: string): Clock | null {
  const m = TIME.exec(text);
  if (!m) return null;
  const clock = {
    hour: Number(m[1]),
    minute: Number(m[2]),
    second: Number(m[3] ?? 0),
    nano: Number((m[4] ?? "").padEnd(9, "0")),
  };
  return clock.hour < 24 && clock.minute < 60 && clock.second < 60
    ? clock
    : null;
}

function parseDate(text: string) {
  const m = DATE.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Rejects 2023-02-30 and the like: the calendar would roll it over.
  const check = new Date(Date.UTC(2000, month - 1, day));
  check.setUTCFullYear(year);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/** Offset of this computer's time zone at that moment, in seconds east of UTC. */
function localOffsetSeconds(at: Date): number {
  return -at.getTimezoneOffset() * 60;
}

/** "53.55, 9.99" (latitude, longitude, optional height) → WGS-84 point. */
function parsePoint(text: string): ParsedValue {
  const parts = text.split(",").map((part) => part.trim());
  if (parts.length < 2 || parts.length > 3) return fail;
  const numbers = parts.map(Number);
  if (parts.some((p) => p === "") || numbers.some((n) => !Number.isFinite(n))) {
    return fail;
  }
  const [lat, lon, height] = numbers;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return fail;
  return height === undefined
    ? ok(new neo4j.types.Point(4326, lon, lat))
    : ok(new neo4j.types.Point(4979, lon, lat, height));
}

/**
 * A JSON array, or comma-separated values. Neo4j wants all items of one
 * type: numbers if every item is one (integers if all are whole), else text.
 */
function parseList(text: string): ParsedValue {
  const trimmed = text.trim();
  if (trimmed === "") return ok([]);
  if (trimmed.startsWith("[")) {
    try {
      const items: unknown = JSON.parse(trimmed);
      if (!Array.isArray(items)) return fail;
      const kinds = new Set(items.map((item) => typeof item));
      if (kinds.size > 1) return fail;
      const [kind] = kinds;
      if (kind !== undefined && !["string", "number", "boolean"].includes(kind))
        return fail;
      if (kind === "number" && items.every(Number.isInteger)) {
        return ok(items.map((n) => neo4j.int(n)));
      }
      return ok(items);
    } catch {
      return fail;
    }
  }
  const items = trimmed.split(",").map((item) => item.trim());
  if (items.every((item) => INTEGER.test(item))) {
    return ok(items.map((item) => neo4j.int(item)));
  }
  if (items.every((item) => item !== "" && Number.isFinite(Number(item)))) {
    return ok(items.map(Number));
  }
  return ok(items);
}

/**
 * Turns what was typed for a new property into the value the driver sends
 * with that type: integers as Neo4j integers (a plain JS number would be
 * stored as a float), dates and times as temporal values, "lat, lon" as a
 * point. Times and date-times with a zone get this computer's offset.
 */
export function parsePropertyValue(
  type: SelectableType,
  raw: string,
  now: Date = new Date()
): ParsedValue {
  const text = raw.trim();
  try {
    switch (type) {
      case "string":
        return ok(raw);
      case "boolean":
        return ok(text === "true");
      case "integer":
        return INTEGER.test(text) ? ok(neo4j.int(text)) : fail;
      case "float": {
        const n = Number(text);
        return text !== "" && Number.isFinite(n) ? ok(n) : fail;
      }
      case "date": {
        const d = parseDate(text);
        return d ? ok(new neo4j.types.Date(d.year, d.month, d.day)) : fail;
      }
      case "localTime": {
        const c = parseClock(text);
        return c
          ? ok(new neo4j.types.LocalTime(c.hour, c.minute, c.second, c.nano))
          : fail;
      }
      case "time": {
        const c = parseClock(text);
        if (!c) return fail;
        return ok(
          new neo4j.types.Time(
            c.hour,
            c.minute,
            c.second,
            c.nano,
            localOffsetSeconds(now)
          )
        );
      }
      case "localDateTime":
      case "dateTime": {
        const [datePart, clockPart = ""] = text.split("T");
        const d = parseDate(datePart);
        const c = parseClock(clockPart);
        if (!d || !c) return fail;
        if (type === "localDateTime") {
          return ok(
            new neo4j.types.LocalDateTime(
              d.year,
              d.month,
              d.day,
              c.hour,
              c.minute,
              c.second,
              c.nano
            )
          );
        }
        const at = new Date(d.year, d.month - 1, d.day, c.hour, c.minute);
        at.setFullYear(d.year);
        return ok(
          new neo4j.types.DateTime(
            d.year,
            d.month,
            d.day,
            c.hour,
            c.minute,
            c.second,
            c.nano,
            localOffsetSeconds(at)
          )
        );
      }
      case "duration": {
        const m = DURATION.exec(text.toUpperCase());
        if (
          !m ||
          text.toUpperCase() === "P" ||
          text.toUpperCase().endsWith("T")
        )
          return fail;
        const n = (i: number) => Number(m[i] ?? 0);
        const seconds = n(7);
        const whole = Math.floor(seconds);
        return ok(
          new neo4j.types.Duration(
            n(1) * 12 + n(2),
            n(3) * 7 + n(4),
            n(5) * 3600 + n(6) * 60 + whole,
            Math.round((seconds - whole) * 1e9)
          )
        );
      }
      case "point":
        return parsePoint(text);
      case "list":
        return parseList(text);
    }
  } catch {
    // The driver rejects values out of range (a 25th month and so on).
    return fail;
  }
  return fail;
}

/** What to show in an empty value field, for types without their own picker. */
export const VALUE_EXAMPLES: Partial<Record<SelectableType, string>> = {
  point: "53.55, 9.99",
  duration: "P1DT2H30M",
  list: "a, b, c",
};
