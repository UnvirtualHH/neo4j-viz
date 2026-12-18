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

const pad = (n: unknown, width = 2) => String(Number(n)).padStart(width, "0");

function dateText(v: { year: unknown; month: unknown; day: unknown }) {
  const year = Number(v.year);
  const y = year < 0 ? `-${pad(-year, 4)}` : pad(year, 4);
  return `${y}-${pad(v.month)}-${pad(v.day)}`;
}

function clockText(v: {
  hour: unknown;
  minute: unknown;
  second: unknown;
  nanosecond: unknown;
}) {
  const nano = Number(v.nanosecond);
  const fraction = nano
    ? `.${String(nano).padStart(9, "0").replace(/0+$/, "")}`
    : "";
  return `${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}${fraction}`;
}

function durationText(v: {
  months: unknown;
  days: unknown;
  seconds: unknown;
  nanoseconds: unknown;
}) {
  const months = Number(v.months);
  const days = Number(v.days);
  let seconds = Number(v.seconds);
  const nanos = Number(v.nanoseconds);
  const hours = Math.floor(seconds / 3600);
  seconds -= hours * 3600;
  const minutes = Math.floor(seconds / 60);
  seconds -= minutes * 60;
  const y = Math.floor(months / 12);
  const m = months % 12;
  let text = "P";
  if (y) text += `${y}Y`;
  if (m) text += `${m}M`;
  if (days) text += `${days}D`;
  let time = "";
  if (hours) time += `${hours}H`;
  if (minutes) time += `${minutes}M`;
  if (seconds || nanos) {
    const fraction = nanos
      ? `.${String(nanos).padStart(9, "0").replace(/0+$/, "")}`
      : "";
    time += `${seconds}${fraction}S`;
  }
  if (time) text += `T${time}`;
  return text === "P" ? "PT0S" : text;
}

const GEOGRAPHIC = new Set([4326, 4979]);

type ItemKind = "integer" | "float" | "boolean" | "string";

/** What a list holds, if it is a list of simple values of one kind. */
function listKind(items: readonly unknown[]): ItemKind | "empty" | null {
  if (items.length === 0) return "empty";
  const kindOf = (item: unknown): ItemKind | null =>
    neo4j.isInt(item)
      ? "integer"
      : typeof item === "number"
        ? "float"
        : typeof item === "boolean"
          ? "boolean"
          : typeof item === "string"
            ? "string"
            : null;
  const first = kindOf(items[0]);
  return first && items.every((item) => kindOf(item) === first) ? first : null;
}

/** "a, b, c"; as JSON if a text item has a comma of its own. */
function listText(items: readonly unknown[]): string {
  if (items.some((item) => typeof item === "string" && item.includes(","))) {
    return JSON.stringify(items);
  }
  return items.map(String).join(", ");
}

/** Edited list text back into items of the kind the list had. */
function parseListLike(kind: ItemKind | "empty", text: string): ParsedValue {
  if (kind === "empty" || text.startsWith("[")) return parseList(text);
  if (text === "") return ok([]);
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  switch (kind) {
    case "integer":
      return parts.every((p) => INTEGER.test(p))
        ? ok(parts.map((p) => neo4j.int(p)))
        : fail;
    case "float": {
      const numbers = parts.map(Number);
      return numbers.every(Number.isFinite) ? ok(numbers) : fail;
    }
    case "boolean":
      return parts.every((p) => p === "true" || p === "false")
        ? ok(parts.map((p) => p === "true"))
        : fail;
    case "string":
      return ok(parts);
  }
}

/**
 * A stored date, time, duration, point or list as the text its edit
 * field shows (the same form `parsePropertyValue` reads), or null for
 * values that are edited otherwise or not at all.
 */
export function editableText(value: unknown): string | null {
  const v = value;
  if (Array.isArray(v)) return listKind(v) ? listText(v) : null;
  if (neo4j.isDate(v)) return dateText(v);
  if (neo4j.isLocalTime(v) || neo4j.isTime(v)) return clockText(v);
  if (neo4j.isLocalDateTime(v) || neo4j.isDateTime(v))
    return `${dateText(v)}T${clockText(v)}`;
  if (neo4j.isDuration(v)) return durationText(v);
  if (neo4j.isPoint(v)) {
    const coords = GEOGRAPHIC.has(Number(v.srid)) ? [v.y, v.x] : [v.x, v.y];
    if (v.z !== undefined) coords.push(v.z);
    return coords.join(", ");
  }
  return null;
}

/**
 * Reads the edited text of a date, time, duration, point or list back
 * into a value of the same kind. A time keeps its zone (offset or named
 * zone), a point its coordinate system, a list the type of its items, so
 * editing never changes more than was typed.
 */
export function reparseLike(original: unknown, raw: string): ParsedValue {
  const v = original;
  const text = raw.trim();
  try {
    if (Array.isArray(v)) {
      const kind = listKind(v);
      return kind ? parseListLike(kind, text) : fail;
    }
    if (neo4j.isPoint(v)) {
      const srid = Number(v.srid);
      if (GEOGRAPHIC.has(srid)) return parsePropertyValue("point", text);
      const parts = text.split(",").map((p) => p.trim());
      const n = parts.map(Number);
      if (
        parts.length < 2 ||
        parts.length > 3 ||
        parts.some((p) => p === "") ||
        n.some((x) => !Number.isFinite(x))
      )
        return fail;
      return n.length === 3
        ? ok(new neo4j.types.Point(9157, n[0], n[1], n[2]))
        : ok(new neo4j.types.Point(7203, n[0], n[1]));
    }
    if (neo4j.isDate(v)) return parsePropertyValue("date", text);
    if (neo4j.isLocalTime(v)) return parsePropertyValue("localTime", text);
    if (neo4j.isLocalDateTime(v))
      return parsePropertyValue("localDateTime", text);
    if (neo4j.isDuration(v)) return parsePropertyValue("duration", text);
    if (neo4j.isTime(v)) {
      const c = parseClock(text);
      if (!c) return fail;
      return ok(
        new neo4j.types.Time(
          c.hour,
          c.minute,
          c.second,
          c.nano,
          Number(v.timeZoneOffsetSeconds)
        )
      );
    }
    if (neo4j.isDateTime(v)) {
      const [datePart, clockPart = ""] = text.split("T");
      const d = parseDate(datePart);
      const c = parseClock(clockPart);
      if (!d || !c) return fail;
      // A named zone (Europe/Berlin) lets Neo4j work out the offset for
      // the new moment; otherwise the fixed offset stays.
      return ok(
        v.timeZoneId
          ? new neo4j.types.DateTime(
              d.year,
              d.month,
              d.day,
              c.hour,
              c.minute,
              c.second,
              c.nano,
              undefined,
              v.timeZoneId
            )
          : new neo4j.types.DateTime(
              d.year,
              d.month,
              d.day,
              c.hour,
              c.minute,
              c.second,
              c.nano,
              Number(v.timeZoneOffsetSeconds)
            )
      );
    }
  } catch {
    return fail;
  }
  return fail;
}
