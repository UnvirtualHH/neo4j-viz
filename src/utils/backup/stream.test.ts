// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { BackupRecord } from "./format";
import { readRecords, recordWriter } from "./stream";

const records: BackupRecord[] = [
  {
    type: "header",
    format: "neo4j-viz-backup",
    version: 1,
    created: "2026-12-18T10:00:00.000Z",
    source: { server: "Neo4j/5.26.0", database: "neo4j" },
    scope: { kind: "all" },
    counts: { nodes: 2, relationships: 0 },
  },
  ...Array.from({ length: 3000 }, (_, i) => ({
    type: "node" as const,
    id: `n${i}`,
    labels: ["Ä", "B"],
    properties: { name: `Name ${i} – ünïcode` },
  })),
  { type: "end", nodes: 3000, relationships: 0 },
];

async function writeAll(gzip: boolean): Promise<Blob> {
  const parts: Uint8Array[] = [];
  const writer = recordWriter(
    new WritableStream({ write: (c) => void parts.push(c) }),
    gzip
  );
  for (const r of records) await writer.write(r);
  await writer.close();
  return new Blob(parts as BlobPart[]);
}

async function readAll(file: Blob) {
  const out: BackupRecord[] = [];
  for await (const r of readRecords(file)) out.push(r);
  return out;
}

describe("backup streams", () => {
  it("writes and reads plain files", async () => {
    const file = await writeAll(false);
    expect(await readAll(file)).toEqual(records);
  });

  it("writes and reads gzipped files, and they are smaller", async () => {
    const plain = await writeAll(false);
    const zipped = await writeAll(true);
    expect(zipped.size).toBeLessThan(plain.size / 5);
    expect(await readAll(zipped)).toEqual(records);
  });

  it("reports how much was read", async () => {
    const file = await writeAll(true);
    let last = 0;
    for await (const _ of readRecords(file, (n) => (last = n))) {
      // read everything
    }
    expect(last).toBe(file.size);
  });

  it("reads a last line without a line break and skips blank lines", async () => {
    const file = new Blob([
      '\n{"type":"end","nodes":0,"relationships":0}\n\n{"type":"end","nodes":1,"relationships":0}',
    ]);
    expect(await readAll(file)).toHaveLength(2);
  });
});
