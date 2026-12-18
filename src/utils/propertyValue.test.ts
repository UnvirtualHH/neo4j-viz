import neo4j from "neo4j-driver";
import { describe, expect, it } from "vitest";
import { parsePropertyValue } from "./propertyValue";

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
