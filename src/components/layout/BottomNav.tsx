import { createSignal, For, Loading, lazy, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { isConnected } from "../../store/connection";
import { removeFromTray, trayDialogs } from "../../store/dialog";
import { setEditorQuery } from "../../store/query";
import {
  AppWindow,
  Clock,
  Database,
  DatabaseBackup,
  Home,
  Server,
  SettingsIcon,
  Star,
} from "../icons";
import Databases from "./items/Databases";
import Favorites from "./items/Favorites";
import History from "./items/History";
import SchemaInfo from "./items/Schema";
import Settings from "./items/Settings";

// Opened rarely: loaded on first use, not with the app.
const BackupWizard = lazy(() => import("../backup/BackupWizard"));

const BottomNav = () => {
  const { t } = useAppContext();
  type Panel =
    "favorites" | "connections" | "schema" | "backup" | "history" | "settings";
  // Only one panel at a time; the nav button toggles it.
  const [open, setOpen] = createSignal<Panel | null>(null);
  const toggle = (panel: Panel) =>
    setOpen((current) => (current === panel ? null : panel));
  const close = () => setOpen(null);

  const navItems: {
    id: "home" | Panel;
    icon: typeof Home;
    tooltip: () => string;
  }[] = [
    { id: "home", icon: Home, tooltip: () => t("nav.query") },
    { id: "favorites", icon: Star, tooltip: () => t("nav.favorites") },
    { id: "connections", icon: Database, tooltip: () => t("nav.connections") },
    { id: "schema", icon: Server, tooltip: () => t("nav.schema") },
    { id: "backup", icon: DatabaseBackup, tooltip: () => t("nav.backup") },
    { id: "history", icon: Clock, tooltip: () => t("nav.history") },
    { id: "settings", icon: SettingsIcon, tooltip: () => t("nav.settings") },
  ];

  return (
    <>
      <Show when={open() === "favorites"}>
        <Favorites
          onClose={close}
          onSelect={(q) => {
            setEditorQuery(q);
            close();
          }}
        />
      </Show>

      <Show when={open() === "connections"}>
        <Databases onClose={close} />
      </Show>

      <Show when={open() === "schema"}>
        <SchemaInfo onClose={close} />
      </Show>

      <Show when={open() === "backup"}>
        <Loading fallback={null}>
          <BackupWizard onClose={close} />
        </Loading>
      </Show>

      <Show when={open() === "history"}>
        <History
          onSelect={(q) => {
            setEditorQuery(q);
            close();
          }}
          onClose={close}
        />
      </Show>

      <Show when={open() === "settings"}>
        <Settings onClose={close} />
      </Show>

      <div class="fixed bottom-2 left-1/2 -translate-x-1/2 z-50 glass rounded-2xl shadow-md px-4 py-1 flex gap-6">
        <For each={navItems}>
          {({ id, icon: Icon, tooltip }) => (
            <button
              type="button"
              data-popup-toggle=""
              aria-expanded={
                id === "home"
                  ? undefined
                  : (String(open() === id) as "true" | "false")
              }
              onClick={() => (id === "home" ? close() : toggle(id))}
              onMouseEnter={() => id === "backup" && BackupWizard.preload()}
              class={[
                "relative group p-2 rounded-lg transition-colors",
                open() === id ? "bg-blue-500/80" : "hover:bg-white/10",
              ]}
            >
              <div class="relative">
                <Icon class="w-5 h-5 text-white" />
                {id === "connections" && (
                  <div
                    class={[
                      "absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-white transition-opacity",
                      isConnected() ? "bg-green-500" : "bg-red-500",
                    ]}
                  />
                )}
              </div>

              <span class="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 text-xs bg-black text-white px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition">
                {tooltip()}
              </span>
            </button>
          )}
        </For>
        <Show when={trayDialogs.length > 0}>
          <div class="flex gap-2 border-l pl-4 ml-4">
            <For each={trayDialogs}>
              {(d) => (
                <button
                  type="button"
                  onClick={() => {
                    d.restore();
                    removeFromTray(d.id);
                  }}
                  title={d.title}
                  class="p-1 text-white hover:text-blue-600"
                >
                  <AppWindow class="w-5 h-5" />
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    </>
  );
};

export default BottomNav;
