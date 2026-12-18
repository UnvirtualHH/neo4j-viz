import { createSignal, For, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  currentDatabase,
  databases,
  isConnected,
} from "../../store/connection";
import { DatabaseBackup, Download, Terminal, Upload, X } from "../icons";
import CommandsPanel from "./CommandsPanel";
import ExportPanel from "./ExportPanel";
import ImportPanel from "./ImportPanel";
import { Note } from "./parts";

type Tab = "export" | "import" | "commands";

/**
 * Backup and restore in one dialog: a file over the connection (any
 * edition, Aura too), or the commands for a real server backup.
 */
const BackupWizard = (props: { onClose: () => void }) => {
  const { t } = useAppContext();
  const [tab, setTab] = createSignal<Tab>("export");
  const [busy, setBusy] = createSignal(false);

  /** The database queries go to, by name. */
  const database = () =>
    currentDatabase() ?? databases().find((d) => d.isDefault)?.name ?? "neo4j";

  const close = () => {
    if (!busy()) props.onClose();
  };

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const tabs: { id: Tab; icon: typeof Download }[] = [
    { id: "export", icon: Download },
    { id: "import", icon: Upload },
    { id: "commands", icon: Terminal },
  ];

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click beside the dialog closes it, as Escape and the close button do
    <div
      class="fixed inset-0 z-[2500] flex items-center justify-center bg-black/30 animate-slide-up"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-title"
        class="w-[640px] max-w-[95vw] max-h-[88vh] flex flex-col bg-white rounded-xl shadow-2xl border border-gray-200"
      >
        <header class="flex items-center gap-2 px-5 pt-4 pb-2">
          <DatabaseBackup class="w-5 h-5 text-blue-600" />
          <h3 id="backup-title" class="font-semibold text-gray-800 flex-1">
            {t("backup.title")}
          </h3>
          <button
            type="button"
            class="p-1 rounded text-gray-500 hover:text-gray-800 hover:bg-gray-100 disabled:opacity-40"
            aria-label={t("backup.close")}
            title={t("backup.close")}
            disabled={busy()}
            onClick={close}
          >
            <X class="w-4 h-4" />
          </button>
        </header>

        <div class="flex gap-1 px-5 border-b border-gray-200" role="tablist">
          <For each={tabs}>
            {({ id, icon: Icon }) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab() === id ? "true" : "false"}
                disabled={busy() && tab() !== id}
                class={[
                  "flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px disabled:opacity-40",
                  tab() === id
                    ? "border-blue-600 text-blue-700 font-medium"
                    : "border-transparent text-gray-600 hover:text-gray-900",
                ]}
                onClick={() => setTab(id)}
              >
                <Icon class="w-4 h-4" />
                {t(`backup.tabs.${id}`)}
              </button>
            )}
          </For>
        </div>

        <div class="px-5 py-4 overflow-y-auto">
          <Show
            when={tab() === "commands" || isConnected()}
            fallback={<Note tone="warn">{t("backup.notConnected")}</Note>}
          >
            <Show when={tab() === "export"}>
              <ExportPanel
                database={database()}
                databaseChoice={currentDatabase()}
                onBusy={setBusy}
              />
            </Show>
            <Show when={tab() === "import"}>
              <ImportPanel
                database={database()}
                onBusy={setBusy}
                onBackupFirst={() => setTab("export")}
                onClose={props.onClose}
              />
            </Show>
            <Show when={tab() === "commands"}>
              <CommandsPanel database={database()} />
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
};

export default BackupWizard;
