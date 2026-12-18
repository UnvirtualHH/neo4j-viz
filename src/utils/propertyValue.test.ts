import neo4j from "neo4j-driver";
import { describe, expect, it } from "vitest";
import { editableText, parsePropertyValue, reparseLike } from "./propertyValue";

const value = (...args: Parameters<typeof parsePropertyValue>) => {
  const parsed = parsePropertyValue(...args);
  if (!parsed.ok) throw new Error(`not parsed: ${args[1]}`);
  return parsed.value;
};

describe("parsePropertyValue", () => {
  it("keeps integers as Neo4j integers, not floats", () => {
    const n = value("integer", " 1990 ");
    expect(neo4j.isInt(n)).toBe(true);
    expect(String(n)).toBe("1990");
    expect(parsePropertyValue("integer", "19.5").ok).toBe(false);
    expect(value("float", "755.2")).toBe(755.2);
    expect(parsePropertyValue("float", "abc").ok).toBe(false);
  });

  it("makes dates and times temporal values", () => {
    const date = value("date", "1189-05-07");
    expect(neo4j.isDate(date)).toBe(true);
    expect(String(date)).toBe("1189-05-07");
    expect(parsePropertyValue("date", "2023-02-30").ok).toBe(false);

    expect(String(value("localTime", "14:30"))).toBe("14:30:00");
    expect(String(value("localDateTime", "2024-05-01T10:30"))).toBe(
      "2024-05-01T10:30:00"
    );

    const time = value("time", "08:15", new Date("2024-01-15T12:00:00Z"));
    expect(neo4j.isTime(time)).toBe(true);
    const dateTime = value("dateTime", "2024-05-01T10:30");
    expect(neo4j.isDateTime(dateTime)).toBe(true);
    expect(String(dateTime)).toMatch(/^2024-05-01T10:30:00(Z|[+-]\d\d:\d\d)$/);
  });

  it("reads ISO durations", () => {
    expect(String(value("duration", "P1Y2M3DT4H5M6.5S"))).toBe(
      "P1Y2M3DT4H5M6.500000000S"
    );
    expect(String(value("duration", "p2w"))).toBe("P14DT");
    expect(parsePropertyValue("duration", "P").ok).toBe(false);
    expect(parsePropertyValue("duration", "PT").ok).toBe(false);
    expect(parsePropertyValue("duration", "3 days").ok).toBe(false);
  });

  it("reads latitude, longitude as a geographic point", () => {
    const point = value("point", "53.55, 9.99") as InstanceType<
      typeof neo4j.types.Point
    >;
    expect(neo4j.isPoint(point)).toBe(true);
    expect([Number(point.srid), point.x, point.y]).toEqual([4326, 9.99, 53.55]);
    expect(Number((value("point", "1, 2, 30") as typeof point).srid)).toBe(
      4979
    );
    expect(parsePropertyValue("point", "95, 10").ok).toBe(false);
    expect(parsePropertyValue("point", "Hamburg").ok).toBe(false);
  });

  it("makes lists of one type", () => {
    expect(value("list", "Altona, Eimsbüttel")).toEqual([
      "Altona",
      "Eimsbüttel",
    ]);
    const ints = value("list", "1, 2, 3") as unknown[];
    expect(ints.every((n) => neo4j.isInt(n))).toBe(true);
    expect(value("list", "1.5, 2")).toEqual([1.5, 2]);
    expect(value("list", '["a", "b"]')).toEqual(["a", "b"]);
    expect(value("list", "[true, false]")).toEqual([true, false]);
    expect(parsePropertyValue("list", '["a", 1]').ok).toBe(false);
    expect(parsePropertyValue("list", '[{"a": 1}]').ok).toBe(false);
  });
});

describe("editing stored dates, times and points", () => {
  const T = neo4j.types;
  /** A field of the parsed value, or undefined if parsing failed. */
  const field = (parsed: ReturnType<typeof reparseLike>, key: string) =>
    parsed.ok ? (parsed.value as Record<string, unknown>)[key] : undefined;
  const roundTrip = (value: unknown) => {
    const text = editableText(value);
    expect(text).not.toBeNull();
    const back = reparseLike(value, text as string);
    expect(back.ok).toBe(true);
    return { text, value: back.ok ? back.value : undefined };
  };

  it("shows each kind the way its field expects it", () => {
    expect(editableText(new T.Date(2024, 3, 7))).toBe("2024-03-07");
    expect(editableText(new T.LocalTime(9, 5, 0, 250_000_000))).toBe(
      "09:05:00.25"
    );
    expect(editableText(new T.LocalDateTime(2024, 3, 7, 14, 30, 0, 0))).toBe(
      "2024-03-07T14:30:00"
    );
    expect(editableText(new T.Duration(14, 3, 9000, 0))).toBe("P1Y2M3DT2H30M");
    expect(editableText(new T.Duration(0, 0, 0, 0))).toBe("PT0S");
    expect(editableText(new T.Point(4326, 9.99, 53.55))).toBe("53.55, 9.99");
    expect(editableText("text")).toBeNull();
    expect(editableText(3)).toBeNull();
  });

  it("reads every kind back unchanged", () => {
    for (const value of [
      new T.Date(2024, 3, 7),
      new T.LocalTime(9, 5, 0, 250_000_000),
      new T.LocalDateTime(2024, 3, 7, 14, 30, 0, 0),
      new T.Duration(14, 3, 9000, 0),
      new T.Point(4326, 9.99, 53.55),
      new T.Point(7203, 1.5, -2),
    ]) {
      expect(roundTrip(value).value?.toString()).toBe(value.toString());
    }
  });

  it("keeps the zone of a time or date-time", () => {
    const fixed = new T.DateTime(2024, 3, 7, 14, 30, 0, 0, 7200);
    const edited = reparseLike(fixed, "2024-12-24T18:00:00");
    expect(field(edited, "timeZoneOffsetSeconds")).toBe(7200);

    const named = new T.DateTime(
      2024,
      3,
      7,
      14,
      30,
      0,
      0,
      undefined,
      "Europe/Berlin"
    );
    const moved = reparseLike(named, "2024-07-01T12:00:00");
    expect(field(moved, "timeZoneId")).toBe("Europe/Berlin");

    const time = new T.Time(8, 0, 0, 0, -18000);
    const later = reparseLike(time, "09:15");
    expect(field(later, "timeZoneOffsetSeconds")).toBe(-18000);
  });

  it("keeps a cartesian point cartesian", () => {
    const edited = reparseLike(new T.Point(9157, 1, 2, 3), "4, 5, 6");
    expect(Number(field(edited, "srid"))).toBe(9157);
  });

  it("rejects what does not fit", () => {
    expect(reparseLike(new T.Date(2024, 3, 7), "2024-02-30").ok).toBe(false);
    expect(reparseLike(new T.Point(4326, 1, 2), "95, 10").ok).toBe(false);
    expect(reparseLike(new T.Duration(0, 1, 0, 0), "1 day").ok).toBe(false);
  });
});

describe("editing lists", () => {
  it("shows a list as comma-separated text, JSON if items have commas", () => {
    expect(editableText([neo4j.int(1), neo4j.int(2)])).toBe("1, 2");
    expect(editableText(["rock", "pop"])).toBe("rock, pop");
    expect(editableText(["Berlin, DE", "Rom"])).toBe('["Berlin, DE","Rom"]');
    expect(editableText([])).toBe("");
    expect(editableText([new neo4j.types.Date(2024, 1, 1)])).toBeNull();
  });

  it("keeps the type of the items", () => {
    const ints = reparseLike([neo4j.int(1)], "4, 5, 6");
    expect(
      ints.ok && (ints.value as unknown[]).every((n) => neo4j.isInt(n))
    ).toBe(true);

    // Text that looks like numbers stays text.
    const words = reparseLike(["a"], "1, 2");
    expect(words.ok && words.value).toEqual(["1", "2"]);

    const floats = reparseLike([1.5], "2, 3.25");
    expect(floats.ok && floats.value).toEqual([2, 3.25]);

    const flags = reparseLike([true], "false, true");
    expect(flags.ok && flags.value).toEqual([false, true]);
  });

  it("drops empty items and accepts JSON", () => {
    const trailing = reparseLike(["a"], "x, y, ");
    expect(trailing.ok && trailing.value).toEqual(["x", "y"]);
    const json = reparseLike(["a"], '["Berlin, DE", "Rom"]');
    expect(json.ok && json.value).toEqual(["Berlin, DE", "Rom"]);
  });

  it("rejects items of another type", () => {
    expect(reparseLike([neo4j.int(1)], "1, zwei").ok).toBe(false);
    expect(reparseLike([true], "ja").ok).toBe(false);
  });
});
