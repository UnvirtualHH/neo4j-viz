/**
 * Writing and reading backup files as streams, so a large database never
 * has to fit into memory at once. gzip comes from the browser.
 */
import { type BackupRecord, parseRecord } from "./format";

export type LineWriter = {
  /** Queues one record; resolves when the stream can take more. */
  write(record: BackupRecord): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
};

const CHUNK = 256 * 1024;

/**
 * Turns records into lines on `target`, gzipped if asked. Lines are
 * collected into chunks of about 256 KB: one write per line would be slow.
 */
export function recordWriter(
  target: WritableStream<Uint8Array>,
  gzip: boolean
): LineWriter {
  const encoder = new TextEncoderStream();
  let readable: ReadableStream<Uint8Array> = encoder.readable;
  if (gzip) {
    readable = readable.pipeThrough(
      new CompressionStream("gzip") as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >
    );
  }
  const piped = readable.pipeTo(target);
  piped.catch(() => {}); // reported through write/close
  const writer = encoder.writable.getWriter();
  let buffer = "";

  const flush = async () => {
    if (!buffer) return;
    const text = buffer;
    buffer = "";
    await writer.ready;
    await writer.write(text);
  };

  return {
    async write(record) {
      buffer += `${JSON.stringify(record)}\n`;
      if (buffer.length >= CHUNK) await flush();
    },
    async close() {
      await flush();
      await writer.close();
      await piped;
    },
    async abort(reason) {
      buffer = "";
      await writer.abort(reason).catch(() => {});
      await piped.catch(() => {});
    },
  };
}

/** gzip files start with these two bytes, whatever their name. */
export async function isGzip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0x1f && head[1] === 0x8b;
}

/**
 * The records of a backup file, one by one. `onBytes` reports how much of
 * the file has been read, for a progress bar.
 */
export async function* readRecords(
  file: Blob,
  onBytes?: (read: number) => void
): AsyncGenerator<BackupRecord> {
  let read = 0;
  let bytes: ReadableStream<Uint8Array> = file.stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.byteLength;
        onBytes?.(read);
        controller.enqueue(chunk);
      },
    })
  );
  if (await isGzip(file)) {
    bytes = bytes.pipeThrough(
      new DecompressionStream("gzip") as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >
    );
  }
  const text = bytes.pipeThrough(
    new TextDecoderStream() as unknown as ReadableWritablePair<
      string,
      Uint8Array
    >
  );
  const reader = text.getReader();
  let rest = "";
  let line = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += value;
      let nl = rest.indexOf("\n");
      while (nl >= 0) {
        const part = rest.slice(0, nl).trim();
        rest = rest.slice(nl + 1);
        line++;
        if (part) yield parseRecord(part, line);
        nl = rest.indexOf("\n");
      }
    }
    line++;
    if (rest.trim()) yield parseRecord(rest.trim(), line);
  } finally {
    reader.releaseLock();
  }
}

/** A target that keeps the file in memory and downloads it when closed. */
export function downloadTarget(filename: string): WritableStream<Uint8Array> {
  const parts: Uint8Array[] = [];
  return new WritableStream<Uint8Array>({
    write(chunk) {
      parts.push(chunk);
    },
    close() {
      const blob = new Blob(parts as BlobPart[]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
}

type SavePicker = (options: {
  suggestedName: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable(): Promise<WritableStream<Uint8Array>> }>;

/**
 * Where the backup goes. Chrome and Edge ask for a place and write straight
 * to disk, which suits large databases; other browsers collect the file in
 * memory and download it at the end. Must be called from a click.
 * Resolves to null when the person cancels the dialog.
 */
export async function chooseTarget(
  filename: string
): Promise<{ target: WritableStream<Uint8Array>; streamed: boolean } | null> {
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker })
    .showSaveFilePicker;
  if (!picker) return { target: downloadTarget(filename), streamed: false };
  try {
    const handle = await picker({
      suggestedName: filename,
      types: [
        {
          description: "Neo4j Viz backup",
          accept: {
            "application/gzip": [".gz"],
            "application/jsonl": [".jsonl"],
          },
        },
      ],
    });
    return { target: await handle.createWritable(), streamed: true };
  } catch (err) {
    if ((err as Error).name === "AbortError") return null;
    // e.g. not allowed in this frame: fall back to a download
    return { target: downloadTarget(filename), streamed: false };
  }
}

/** e.g. "neo4j-movies-2026-12-18-1430.jsonl.gz" */
export function backupFileName(
  database: string,
  gzip: boolean,
  now = new Date()
) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const safe = database.replace(/[^\w.-]+/g, "_");
  return `neo4j-${safe}-${stamp}.jsonl${gzip ? ".gz" : ""}`;
}
