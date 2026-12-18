import { createSignal, For, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  CancelledError,
  countGraph,
  countLeftovers,
  type GraphCounts,
  type ImportMode,
  type ImportProgress,
  type ImportReport,
  importBackup,
  removeLeftovers,
  scanBackup,
} from "../../service/backup";
import { connectionDetails } from "../../store/connection";
import { setEditorQuery } from "../../store/query";
import type { BackupSummary } from "../../utils/backup/format";
import { Upload } from "../icons";
import {
  dangerButton,
  field,
  formatCount,
  Note,
  Progress,
  primaryButton,
  Section,
  secondaryButton,
} from "./parts";

type Scan =
  | { kind: "none" }
  | { kind: "reading"; share: number }
  | { kind: "ready"; summary: BackupSummary }
  | { kind: "invalid"; message: string };

type Status =
  | { kind: "idle" }
  | { kind: "running"; stop: AbortController }
  | { kind: "done"; report: ImportReport }
  | { kind: "failed"; message: string | null };

const ImportPanel = (props: {
  database: string;
  onBusy: (busy: boolean) => void;
  onBackupFirst: () => void;
  onClose: () => void;
}) => {
  const app = useAppContext();
  const { t } = app;
  let input: HTMLInputElement | undefined;
  const [file, setFile] = createSignal<File | null>(null);
  const [scan, setScan] = createSignal<Scan>({ kind: "none" });
  const [target, setTarget] = createSignal<GraphCounts | null>(null);
  const [leftovers, setLeftovers] = createSignal(0);
  const [removing, setRemoving] = createSignal(false);
  const [removed, setRemoved] = createSignal(false);
  const [mode, setMode] = createSignal<ImportMode>("add");
  const [confirm, setConfirm] = createSignal("");
  const [status, setStatus] = createSignal<Status>({ kind: "idle" });
  // Apart from the status, so the progress view (and its cancel button)
  // is not rebuilt on every step.
  const [progress, setProgress] = createSignal<ImportProgress | null>(null);

  const refreshTarget = () => {
    countGraph({ kind: "all" })
      .then(setTarget)
      .catch(() => setTarget(null));
    countLeftovers()
      .then(setLeftovers)
      .catch(() => setLeftovers(0));
  };
  onSettled(refreshTarget);

  const countText = (c: { nodes: number; relationships: number }) =>
    t("backup.counts", {
      nodes: formatCount(c.nodes, app.locale),
      relationships: formatCount(c.relationships, app.locale),
    });

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setStatus({ kind: "idle" });
    // A new file starts safe: adding, nothing confirmed.
    setMode("add");
    setConfirm("");
    setScan({ kind: "reading", share: 0 });
    try {
      const summary = await scanBackup(chosen, {
        onBytes: (read) =>
          setScan({
            kind: "reading",
            share: chosen.size ? read / chosen.size : 1,
          }),
      });
      if (!summary.header) throw new Error(t("backup.import.fromUnknown"));
      setScan({ kind: "ready", summary });
    } catch (err) {
      setScan({ kind: "invalid", message: (err as Error).message });
    }
  };

  const running = () => status().kind === "running";
  const ready = () => {
    const s = scan();
    return s.kind === "ready" ? s.summary : null;
  };
  const canStart = () =>
    !!ready() &&
    !running() &&
    leftovers() === 0 &&
    (mode() === "add" || confirm().trim() === props.database);

  const start = async () => {
    const chosen = file();
    if (!chosen) return;
    const stop = new AbortController();
    setProgress(null);
    setStatus({ kind: "running", stop });
    setRemoved(false);
    props.onBusy(true);
    try {
      const report = await importBackup(chosen, {
        mode: mode(),
        signal: stop.signal,
        onProgress: setProgress,
      });
      setStatus({ kind: "done", report });
    } catch (err) {
      setStatus({
        kind: "failed",
        message: err instanceof CancelledError ? null : (err as Error).message,
      });
    } finally {
      props.onBusy(false);
      refreshTarget();
    }
  };

  const takeBack = async () => {
    setRemoving(true);
    try {
      await removeLeftovers();
      setRemoved(true);
    } finally {
      setRemoving(false);
      refreshTarget();
    }
  };

  const share = (p: ImportProgress | null) => {
    const size = file()?.size ?? 0;
    if (!p || !size) return null;
    if (p.phase === "clearing" || p.phase === "preparing") return null;
    if (p.phase === "finishing" || p.phase === "indexes") return 1;
    return p.read / size;
  };

  const top = (counts: Record<string, number>) =>
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);

  return (
    <div>
      <p class="text-sm text-gray-700 mb-4">
        {t("backup.import.intro", { database: props.database })}
      </p>

      <Show when={removed() && status().kind === "idle"}>
        <Note tone="ok">{t("backup.import.removed")}</Note>
      </Show>
      <Show when={leftovers() > 0 && status().kind === "idle"}>
        <Note tone="warn">
          <p>
            {t("backup.import.leftovers", {
              count: formatCount(leftovers(), app.locale),
            })}
          </p>
          <button
            type="button"
            class={`${secondaryButton} mt-2`}
            disabled={removing()}
            onClick={() => void takeBack()}
          >
            {removing()
              ? t("backup.import.removing")
              : t("backup.import.removeLeftovers")}
          </button>
        </Note>
      </Show>

      <input
        ref={(el) => (input = el)}
        type="file"
        accept=".gz,.jsonl,.json,application/gzip"
        class="hidden"
        data-testid="backup-file"
        onChange={(e) => void pick(e.currentTarget.files?.[0])}
      />
      <Show when={!running() && status().kind !== "done"}>
        <button
          type="button"
          class={`${file() ? secondaryButton : primaryButton} inline-flex items-center gap-2 mb-4`}
          onClick={() => {
            if (input) input.value = "";
            input?.click();
          }}
        >
          <Upload class="w-4 h-4" />
          {file() ? t("backup.import.other") : t("backup.import.choose")}
        </button>
        <Show when={file()}>
          {(f) => (
            <span class="ml-2 text-xs font-mono text-gray-600 break-all">
              {f().name}
            </span>
          )}
        </Show>
      </Show>

      <Show when={scan().kind === "reading" && scan()} keyed>
        {(s) =>
          s.kind === "reading" && (
            <Progress share={s.share} label={t("backup.import.reading")} />
          )
        }
      </Show>
      <Show when={scan().kind === "invalid" && scan()} keyed>
        {(s) =>
          s.kind === "invalid" && (
            <Note tone="error">
              {t("backup.import.invalid", { message: s.message })}
            </Note>
          )
        }
      </Show>

      <Show when={ready()} keyed>
        {(summary) => (
          <>
            <Section title={t("backup.import.file")}>
              <p class="text-sm text-gray-700">
                {t("backup.import.from", {
                  date: new Date(summary.header?.created ?? "").toLocaleString(
                    app.locale === "de" ? "de-DE" : "en-US"
                  ),
                  database:
                    summary.header?.source.database ??
                    t("backup.import.fromUnknown"),
                  server:
                    summary.header?.source.server ??
                    t("backup.import.fromUnknown"),
                })}
              </p>
              <Show
                when={
                  summary.header?.scope.kind === "labels" &&
                  summary.header.scope
                }
                keyed
              >
                {(scope) =>
                  scope.kind === "labels" && (
                    <p class="text-sm text-gray-700">
                      {t("backup.import.scopeLabels", {
                        labels: scope.labels.join(", "),
                      })}
                    </p>
                  )
                }
              </Show>
              <p
                class="text-sm font-medium text-gray-800 mt-1"
                data-testid="backup-contents"
              >
                {t("backup.import.contents", {
                  nodes: formatCount(summary.nodes, app.locale),
                  relationships: formatCount(summary.relationships, app.locale),
                  schema: String(summary.schema.length),
                })}
              </p>
              <div class="flex flex-wrap gap-1 mt-2">
                <For each={top(summary.labels)}>
                  {([label, count]) => (
                    <span class="px-2 py-0.5 rounded-full bg-gray-100 text-xs text-gray-700">
                      {label} {formatCount(count, app.locale)}
                    </span>
                  )}
                </For>
                <For each={top(summary.types)}>
                  {([type, count]) => (
                    <span class="px-2 py-0.5 rounded-md bg-gray-100 text-xs font-mono text-gray-700">
                      {type} {formatCount(count, app.locale)}
                    </span>
                  )}
                </For>
              </div>
            </Section>
            <Show when={!summary.complete}>
              <Note tone="warn">{t("backup.import.incomplete")}</Note>
            </Show>
          </>
        )}
      </Show>

      <Show when={ready() && status().kind === "idle"}>
        <Section title={t("backup.import.targetTitle")}>
          <p class="text-sm text-gray-800 mb-2" data-testid="restore-target">
            {t("backup.import.target", {
              database: props.database,
              server: connectionDetails()?.uri ?? "?",
              counts: target() ? countText(target() as GraphCounts) : "…",
            })}
          </p>
          <label class="flex items-start gap-2 text-sm text-gray-800 py-1">
            <input
              type="radio"
              name="restore-mode"
              class="mt-1"
              checked={mode() === "add"}
              onChange={() => setMode("add")}
            />
            <span>
              <span class="font-medium">{t("backup.import.modeAdd")}</span>
              <span class="block text-xs text-gray-600">
                {t("backup.import.modeAddHint")}
              </span>
            </span>
          </label>
          <label class="flex items-start gap-2 text-sm text-gray-800 py-1">
            <input
              type="radio"
              name="restore-mode"
              class="mt-1"
              checked={mode() === "replace"}
              onChange={() => setMode("replace")}
            />
            <span>
              <span class="font-medium text-red-700">
                {t("backup.import.modeReplace")}
              </span>
              <span class="block text-xs text-gray-600">
                {t("backup.import.modeReplaceHint")}
              </span>
            </span>
          </label>
          <Show when={mode() === "replace"}>
            <div class="ml-6 mt-2">
              <button
                type="button"
                class="text-sm text-blue-600 hover:underline mb-2"
                onClick={props.onBackupFirst}
              >
                {t("backup.import.backupFirst")}
              </button>
              <label class="block text-xs text-gray-600 mb-1">
                {t("backup.import.confirm", { database: props.database })}
                <input
                  class={`${field} mt-1 font-mono`}
                  value={confirm()}
                  onInput={(e) => setConfirm(e.currentTarget.value)}
                  autocomplete="off"
                />
              </label>
            </div>
          </Show>
        </Section>
        <button
          type="button"
          class={mode() === "replace" ? dangerButton : primaryButton}
          disabled={!canStart()}
          onClick={() => void start()}
        >
          {t("backup.import.start")}
        </button>
      </Show>

      <Show when={status().kind === "running" && status()} keyed>
        {(s) =>
          s.kind === "running" && (
            <>
              <Progress
                share={share(progress())}
                label={t(
                  `backup.import.phase.${progress()?.phase ?? "preparing"}`
                )}
              />
              <Show when={progress()}>
                {(p) => (
                  <p class="text-sm text-gray-600 mb-3 tabular-nums">
                    {countText(p())}
                  </p>
                )}
              </Show>
              <button
                type="button"
                class={secondaryButton}
                onClick={() => s.stop.abort()}
              >
                {t("backup.cancel")}
              </button>
            </>
          )
        }
      </Show>

      <Show when={status().kind === "done" && status()} keyed>
        {(s) =>
          s.kind === "done" && (
            <>
              <Note tone="ok">
                <p data-testid="restore-done">
                  {t("backup.import.done", {
                    nodes: formatCount(s.report.nodes, app.locale),
                    relationships: formatCount(
                      s.report.relationships,
                      app.locale
                    ),
                  })}
                </p>
                <p class="mt-1">
                  {t("backup.import.schemaDone", {
                    created: String(s.report.schemaCreated),
                    skipped: String(s.report.schemaSkipped.length),
                  })}
                </p>
              </Note>
              <Show when={s.report.missingEnds > 0}>
                <Note tone="warn">
                  {t("backup.import.missingEnds", {
                    count: formatCount(s.report.missingEnds, app.locale),
                  })}
                </Note>
              </Show>
              <Show when={s.report.schemaFailed.length > 0}>
                <Note tone="warn">
                  <For each={s.report.schemaFailed}>
                    {(problem) => (
                      <p class="text-xs break-words">
                        {t("backup.import.schemaFailed", problem)}
                      </p>
                    )}
                  </For>
                </Note>
              </Show>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class={primaryButton}
                  onClick={() => {
                    setEditorQuery(
                      "MATCH (n)\nOPTIONAL MATCH (n)-[r]-(m)\nRETURN n, r, m\nLIMIT 300"
                    );
                    props.onClose();
                  }}
                >
                  {t("backup.import.showGraph")}
                </button>
                <button
                  type="button"
                  class={secondaryButton}
                  onClick={() => {
                    setStatus({ kind: "idle" });
                    setScan({ kind: "none" });
                    setFile(null);
                  }}
                >
                  {t("backup.import.other")}
                </button>
              </div>
            </>
          )
        }
      </Show>

      <Show when={status().kind === "failed" && status()} keyed>
        {(s) =>
          s.kind === "failed" && (
            <Note tone={s.message ? "error" : "warn"}>
              <p>
                {s.message
                  ? t("backup.import.failed", { message: s.message })
                  : t("backup.import.cancelled")}
              </p>
              <Show when={removed()}>
                <p class="mt-1 font-medium">{t("backup.import.removed")}</p>
              </Show>
              <Show when={leftovers() > 0}>
                <p class="mt-1">{t("backup.import.partial")}</p>
                <button
                  type="button"
                  class={`${secondaryButton} mt-2`}
                  disabled={removing()}
                  onClick={() => void takeBack()}
                >
                  {removing()
                    ? t("backup.import.removing")
                    : t("backup.import.undoPartial")}
                </button>
              </Show>
            </Note>
          )
        }
      </Show>
    </div>
  );
};

export default ImportPanel;
