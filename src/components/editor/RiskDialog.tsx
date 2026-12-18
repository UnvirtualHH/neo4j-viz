import { Portal } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  CancelledError,
  countGraph,
  type ExportProgress,
  exportBackup,
  type GraphCounts,
} from "../../service/backup";
import {
  backupFileName,
  chooseTarget,
  recordWriter,
} from "../../utils/backup/stream";
import type { QueryRisk } from "../../utils/queryRisk";
import {
  formatCount,
  Note,
  Progress,
  primaryButton,
  secondaryButton,
} from "../backup/parts";
import { AlertTriangle } from "../icons";

export type RiskDecision = {
  run: boolean;
  /** Don't ask again in this browser session. */
  quiet: boolean;
};

/**
 * Asked before a query that deletes or changes a lot: run it, back up
 * first and then run it, or leave it.
 */
const RiskDialog = (props: {
  risk: QueryRisk;
  /** Name for the file. */
  database: string;
  /** null: the server's default database. */
  databaseChoice: string | null;
  onDecide: (decision: RiskDecision) => void;
}) => {
  const app = useAppContext();
  const { t } = app;
  const [quiet, setQuiet] = createSignal(false);
  const [counts, setCounts] = createSignal<GraphCounts | null>(null);
  const [backingUp, setBackingUp] = createSignal<AbortController | null>(null);
  const [progress, setProgress] = createSignal<ExportProgress | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);

  const count = (n: number) => formatCount(n, app.locale);
  const decide = (run: boolean) => props.onDecide({ run, quiet: quiet() });

  onSettled(() => {
    countGraph({ kind: "all" })
      .then(setCounts)
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !backingUp()) decide(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const backUpThenRun = async () => {
    // First thing in the click: the save dialog needs the user's gesture.
    const target = await chooseTarget(backupFileName(props.database, true));
    if (!target) return;
    const stop = new AbortController();
    setFailed(null);
    setProgress(null);
    setBackingUp(stop);
    try {
      await exportBackup(recordWriter(target.target, true), {
        scope: { kind: "all" },
        database: props.databaseChoice,
        signal: stop.signal,
        onProgress: setProgress,
      });
      decide(true);
    } catch (err) {
      setBackingUp(null);
      if (!(err instanceof CancelledError))
        setFailed(err instanceof Error ? err.message : String(err));
    }
  };

  const share = (p: ExportProgress | null) => {
    if (!p) return null;
    const total = p.total.nodes + p.total.relationships;
    return total ? (p.nodes + p.relationships) / total : null;
  };

  return (
    <Portal>
      <div class="fixed inset-0 z-[2500] flex items-center justify-center bg-black/30 animate-slide-up">
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="risk-title"
          aria-describedby="risk-what"
          class="w-[540px] max-w-[95vw] bg-white rounded-xl shadow-2xl border border-gray-200 p-5"
        >
          <h3
            id="risk-title"
            class="font-semibold text-gray-800 flex items-center gap-2 mb-2"
          >
            <AlertTriangle class="w-5 h-5 text-amber-500" />
            {t("risk.title")}
          </h3>
          <p
            id="risk-what"
            class="text-sm text-gray-800"
            data-testid="risk-what"
          >
            {props.risk.deletes >= props.risk.changes
              ? t("risk.deletes", { count: count(props.risk.deletes) })
              : t("risk.changes", { count: count(props.risk.changes) })}
          </p>
          <p class="text-xs text-gray-500 mt-1">{t("risk.estimate")}</p>

          <Show
            when={backingUp()}
            fallback={
              <>
                <p class="text-sm text-gray-700 mt-3">
                  {t("risk.backupHint", {
                    counts: counts()
                      ? t("backup.counts", {
                          nodes: count(counts()?.nodes ?? 0),
                          relationships: count(counts()?.relationships ?? 0),
                        })
                      : "…",
                  })}
                </p>
                <Show when={failed()}>
                  {(message) => (
                    <div class="mt-3">
                      <Note tone="error">
                        {t("risk.backupFailed", { message: message() })}
                      </Note>
                    </div>
                  )}
                </Show>
                <label class="flex items-center gap-2 text-sm text-gray-700 mt-4">
                  <input
                    type="checkbox"
                    checked={quiet()}
                    onChange={(e) => setQuiet(e.currentTarget.checked)}
                  />
                  {t("risk.quiet")}
                </label>
                <div class="flex flex-wrap items-center gap-2 mt-4">
                  <button
                    type="button"
                    class={`${secondaryButton} mr-auto`}
                    onClick={() => decide(false)}
                  >
                    {t("risk.cancel")}
                  </button>
                  <button
                    type="button"
                    class={secondaryButton}
                    onClick={() => decide(true)}
                  >
                    {t("risk.runAnyway")}
                  </button>
                  <button
                    type="button"
                    class={primaryButton}
                    onClick={backUpThenRun}
                  >
                    {t("risk.backUpFirst")}
                  </button>
                </div>
              </>
            }
          >
            {(stop) => (
              <div class="mt-4">
                <Progress
                  share={share(progress())}
                  label={t("risk.backingUp")}
                />
                <div class="flex justify-end mt-3">
                  <button
                    type="button"
                    class={secondaryButton}
                    onClick={() => stop().abort()}
                  >
                    {t("backup.cancel")}
                  </button>
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
    </Portal>
  );
};

export default RiskDialog;
