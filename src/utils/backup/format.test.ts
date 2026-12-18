// @vitest-environment node
import neo4j from "neo4j-driver";
import { describe, expect, it } from "vitest";
import {
  BackupFormatError,
  decodeProperties,
  decodeValue,
  encodeProperties,
  encodeValue,
  parseRecord,
  UnsupportedValueError,
} from "./format";

/** What a value looks like after a trip through a file. */
const roundTrip = (value: unknown) =>
  decodeValue(JSON.parse(JSON.stringify(encodeValue(value))));

describe("encodeValue", () => {
  it("keeps plain values plain", () => {
    expect(encodeValue("Anna")).toBe("Anna");
    expect(encodeValue(true)).toBe(true);
    expect(encodeValue(null)).toBe(null);
    expect(encodeValue(neo4j.int(42))).toBe(42);
    expect(encodeValue(1.5)).toBe(1.5);
  });

  it("marks what JSON would lose", () => {
    expect(encodeValue(3)).toEqual({ $float: 3 });
    expect(encodeValue(Number.NaN)).toEqual({ $float: "NaN" });
    expect(encodeValue(neo4j.int("9007199254740993"))).toEqual({
      $int: "9007199254740993",
    });
  });

  it("writes temporal values and points as arrays", () => {
    expect(encodeValue(new neo4j.types.Date(2024, 5, 1))).toEqual({
      $date: [2024, 5, 1],
    });
    expect(
      encodeValue(
        new neo4j.types.DateTime(2024, 3, 31, 2, 30, 0, 0, 3600, null)
      )
    ).toEqual({ $datetime: [2024, 3, 31, 2, 30, 0, 0, 3600, null] });
    expect(encodeValue(new neo4j.types.Point(4326, 9.99, 53.55))).toEqual({
      $point: [4326, 9.99, 53.55],
    });
  });

  it("refuses what it does not know", () => {
    expect(() => encodeValue({ some: "map" })).toThrow(UnsupportedValueError);
  });
});

describe("round trip", () => {
  it("keeps integers integers and floats floats", () => {
    const back = roundTrip(neo4j.int(7));
    expect(neo4j.isInt(back)).toBe(true);
    expect(roundTrip(3)).toBe(3);
    expect(neo4j.isInt(roundTrip(3))).toBe(false);
    expect(roundTrip(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(String(roundTrip(neo4j.int("-9223372036854775808")))).toBe(
      "-9223372036854775808"
    );
  });

  it("keeps every temporal type with its zone", () => {
    const values = [
      new neo4j.types.Date(1999, 12, 31),
      new neo4j.types.LocalTime(23, 59, 58, 123456789),
      new neo4j.types.Time(8, 0, 0, 0, -18000),
      new neo4j.types.LocalDateTime(2024, 2, 29, 12, 0, 0, 1),
      new neo4j.types.DateTime(
        2024,
        7,
        1,
        9,
        30,
        0,
        0,
        undefined,
        "Europe/Berlin"
      ),
      new neo4j.types.DateTime(2024, 7, 1, 9, 30, 0, 0, 7200, null),
      new neo4j.types.Duration(14, 3, 3600, 5),
    ];
    for (const value of values) {
      expect(String(roundTrip(value))).toBe(String(value));
      expect(Object.getPrototypeOf(roundTrip(value))).toBe(
        Object.getPrototypeOf(value)
      );
    }
  });

  it("keeps points, lists and bytes", () => {
    const point = roundTrip(new neo4j.types.Point(9157, 1, 2.5, 3)) as {
      srid: unknown;
      x: number;
      y: number;
      z?: number;
    };
    expect(neo4j.isPoint(point)).toBe(true);
    expect([Number(point.srid), point.x, point.y, point.z]).toEqual([
      9157, 1, 2.5, 3,
    ]);
    const list = roundTrip([neo4j.int(1), neo4j.int(2)]) as unknown[];
    expect(list.every((v) => neo4j.isInt(v))).toBe(true);
    expect(roundTrip([1.5, 2])).toEqual([1.5, 2]);
    expect(
      Array.from(roundTrip(new Int8Array([-1, 0, 127])) as Int8Array)
    ).toEqual([-1, 0, 127]);
  });

  it("works on whole property maps", () => {
    const props = { name: "Anna", age: neo4j.int(30), score: 0.5 };
    const back = decodeProperties(
      JSON.parse(JSON.stringify(encodeProperties(props)))
    );
    expect(back.name).toBe("Anna");
    expect(neo4j.isInt(back.age)).toBe(true);
    expect(back.score).toBe(0.5);
  });
});

describe("parseRecord", () => {
  it("reads valid records", () => {
    expect(
      parseRecord(
        '{"type":"node","id":"4:x:1","labels":["A"],"properties":{}}',
        3
      )
    ).toMatchObject({ type: "node", labels: ["A"] });
  });

  it("names the line of a broken record", () => {
    expect(() => parseRecord("{nope", 7)).toThrow(BackupFormatError);
    expect(() => parseRecord('{"type":"node","id":1}', 8)).toThrow(/Line 8/);
    expect(() =>
      parseRecord(
        '{"type":"header","format":"neo4j-viz-backup","version":99}',
        1
      )
    ).toThrow(/newer version/);
  });
});
