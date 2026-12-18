import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  CancelledError,
  countGraph,
  type ExportProgress,
  type ExportResult,
  exportBackup,
  type GraphCounts,
} from "../../service/backup";
import { getFullSchema } from "../../service/cypher";
import { currentView } from "../../store/view";
import {
  type BackupScope,
  UnsupportedValueError,
} from "../../utils/backup/format";
import {
  backupFileName,
  chooseTarget,
  recordWriter,
} from "../../utils/backup/stream";
import {
  formatCount,
  Note,
  Progress,
  primaryButton,
  Section,
  secondaryButton,
} from "./parts";

type Status =
  | { kind: "idle" }
  | { kind: "running"; stop: AbortController }
  | { kind: "done"; result: ExportResult; file: string; streamed: boolean }
  | { kind: "cancelled" }
  | { kind: "error"; message: string };

const ExportPanel = (props: {
  database: string;
  /** null: the server's default database. */
  databaseChoice: string | null;
  onBusy: (busy: boolean) => void;
}) => {
  const app = useAppContext();
  const { t } = app;
  const [scopeKind, setScopeKind] = createSignal<"all" | "labels" | "view">(
    "all"
  );
  // The wizard covers the graph, so what it shows stays as it is.
  const view = currentView();
  const [chosen, setChosen] = createSignal<string[]>([]);
  const [labels, setLabels] = createSignal<string[]>([]);
  const [gzip, setGzip] = createSignal(true);
  const [counts, setCounts] = createSignal<GraphCounts | null>(null);
  const [status, setStatus] = createSignal<Status>({ kind: "idle" });
  // Apart from the status, so the progress view (and its cancel button)
  // is not rebuilt on every step.
  const [progress, setProgress] = createSignal<ExportProgress | null>(null);

  const scopeOf = (
    kind: "all" | "labels" | "view",
    labels: string[]
  ): BackupScope =>
    kind === "all"
      ? { kind: "all" }
      : kind === "view"
        ? { kind: "view", ...view }
        : { kind: "labels", labels };
  const scope = () => scopeOf(scopeKind(), chosen());

  onSettled(() => {
    getFullSchema()
      .then((schema) =>
        setLabels(
          (schema.labels ?? [])
            .filter((l) => !l.startsWith("__Viz"))
            .sort((a, b) => a.localeCompare(b))
        )
      )
      .catch(() => setLabels([]));
  });

  // Count again whenever the scope changes; ignore answers that come late.
  let asked = 0;
  createEffect(
    () => ({ kind: scopeKind(), labels: chosen() }),
    ({ kind, labels }) => {
      const ask = ++asked;
      setCounts(null);
      if (kind === "labels" && labels.length === 0) return;
      countGraph(scopeOf(kind, labels))
        .then((c) => ask === asked && setCounts(c))
        .catch(() => {});
    }
  );

  const toggleLabel = (label: string) =>
    setChosen((list) =>
      list.includes(label) ? list.filter((l) => l !== label) : [...list, label]
    );

  const running = () => status().kind === "running";
  const canStart = () =>
    !running() && (scopeKind() !== "labels" || chosen().length > 0);

  const start = async () => {
    const file = backupFileName(props.database, gzip());
    // First thing in the click: the save dialog needs the user's gesture.
    const target = await chooseTarget(file);
    if (!target) return;
    const stop = new AbortController();
    setProgress(null);
    setStatus({ kind: "running", stop });
    props.onBusy(true);
    try {
      const result = await exportBackup(recordWriter(target.target, gzip()), {
        scope: scope(),
        database: props.databaseChoice,
        signal: stop.signal,
        onProgress: setProgress,
      });
      setStatus({ kind: "done", result, file, streamed: target.streamed });
    } catch (err) {
      if (err instanceof CancelledError) setStatus({ kind: "cancelled" });
      else if (err instanceof UnsupportedValueError)
        setStatus({
          kind: "error",
          message: t("backup.export.unsupported", { key: err.key ?? "?" }),
        });
      else setStatus({ kind: "error", message: (err as Error).message });
    } finally {
      props.onBusy(false);
    }
  };

  const share = (p: ExportProgress | null) => {
    if (!p) return null;
    const total = p.total.nodes + p.total.relationships;
    return total ? (p.nodes + p.relationships) / total : null;
  };

  const countText = (c: { nodes: number; relationships: number }) =>
    t("backup.counts", {
      nodes: formatCount(c.nodes, app.locale),
      relationships: formatCount(c.relationships, app.locale),
    });

  return (
    <div>
      <p class="text-sm text-gray-700 mb-4">
        {t("backup.export.intro", { database: props.database })}
      </p>

      <Show
        when={status().kind === "idle"}
        fallback={
          <div>
            <Show when={status().kind === "running" && status()} keyed>
              {(s) =>
                s.kind === "running" && (
                  <>
                    <Progress
                      share={share(progress())}
                      label={t(
                        `backup.export.phase.${progress()?.phase ?? "schema"}`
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
                  <Note tone="ok">
                    <p>
                      {t("backup.export.done", {
                        nodes: formatCount(s.result.nodes, app.locale),
                        relationships: formatCount(
                          s.result.relationships,
                          app.locale
                        ),
                        schema: String(s.result.schema),
                      })}
                    </p>
                    <p class="mt-1 font-mono text-xs break-all">
                      {t(
                        s.streamed
                          ? "backup.export.savedAs"
                          : "backup.export.downloaded",
                        { file: s.file }
                      )}
                    </p>
                  </Note>
                )
              }
            </Show>
            <Show when={status().kind === "cancelled"}>
              <Note tone="warn">{t("backup.export.cancelled")}</Note>
            </Show>
            <Show when={status().kind === "error" && status()} keyed>
              {(s) =>
                s.kind === "error" && (
                  <Note tone="error">
                    {t("backup.export.failed", { message: s.message })}
                  </Note>
                )
              }
            </Show>
            <Show when={!running()}>
              <button
                type="button"
                class={secondaryButton}
                onClick={() => setStatus({ kind: "idle" })}
              >
                {t("backup.export.again")}
              </button>
            </Show>
          </div>
        }
      >
        <Section title={t("backup.export.scope")}>
          <label class="flex items-center gap-2 text-sm text-gray-800 py-0.5">
            <input
              type="radio"
              name="backup-scope"
              checked={scopeKind() === "all"}
              onChange={() => setScopeKind("all")}
            />
            {t("backup.export.scopeAll")}
          </label>
          <label class="flex items-center gap-2 text-sm text-gray-800 py-0.5">
            <input
              type="radio"
              name="backup-scope"
              checked={scopeKind() === "labels"}
              onChange={() => setScopeKind("labels")}
            />
            {t("backup.export.scopeLabels")}
          </label>
          <label
            class={[
              "flex items-center gap-2 text-sm py-0.5",
              view.nodes.length ? "text-gray-800" : "text-gray-400",
            ]}
          >
            <input
              type="radio"
              name="backup-scope"
              disabled={view.nodes.length === 0}
              checked={scopeKind() === "view"}
              onChange={() => setScopeKind("view")}
            />
            {view.nodes.length
              ? t("backup.export.scopeView")
              : t("backup.export.scopeViewEmpty")}
          </label>
          <Show when={scopeKind() === "labels"}>
            <div class="ml-6 mt-1">
              <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                <For each={labels()}>
                  {(label) => (
                    <button
                      type="button"
                      aria-pressed={chosen().includes(label) ? "true" : "false"}
                      class={[
                        "px-2 py-0.5 rounded-full text-xs border",
                        chosen().includes(label)
                          ? "bg-blue-600 border-blue-600 text-white"
                          : "border-gray-300 text-gray-700 hover:bg-gray-100",
                      ]}
                      onClick={() => toggleLabel(label)}
                    >
                      {label}
                    </button>
                  )}
                </For>
              </div>
              <p class="text-xs text-gray-500 mt-1">
                {chosen().length
                  ? t("backup.export.scopeLabelsHint")
                  : t("backup.export.noLabels")}
              </p>
            </div>
          </Show>
          <p
            class="text-sm text-gray-600 mt-2 tabular-nums"
            data-testid="backup-counts"
          >
            <Show
              when={counts()}
              fallback={
                scopeKind() !== "labels" || chosen().length
                  ? t("backup.counting")
                  : ""
              }
            >
              {(c) => countText(c())}
            </Show>
          </p>
        </Section>

        <label class="flex items-center gap-2 text-sm text-gray-800 mb-3">
          <input
            type="checkbox"
            checked={gzip()}
            onChange={(e) => setGzip(e.currentTarget.checked)}
          />
          {t("backup.export.gzip")}
        </label>

        <Note>
          <p>{t("backup.export.notIncluded")}</p>
          <p class="mt-1">{t("backup.export.consistency")}</p>
        </Note>

        <button
          type="button"
          class={primaryButton}
          disabled={!canStart()}
          onClick={() => void start()}
        >
          {t("backup.export.start")}
        </button>
      </Show>
    </div>
  );
};

export default ExportPanel;
