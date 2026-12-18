import { createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../../AppContext";
import {
  connectionDetails,
  connectToNeo4j,
  currentDatabase,
  databases,
  disconnectNeo4j,
  isConnected,
  lastConnectionDetails,
  selectDatabase,
  serverInfo,
} from "../../../store/connection";
import { onClickOutside } from "../../../utils/clickOutside";
import { connectionHint } from "../../../utils/connectionHint";
import { Database, LogOut, Plug, Server, User } from "../../icons";

const Databases = (props: { onClose: () => void }) => {
  const { t } = useAppContext();
  let popupRef: HTMLDivElement | undefined;

  const last = lastConnectionDetails();
  const [uri, setUri] = createSignal(last?.uri ?? "bolt://localhost:7687");
  const [username, setUsername] = createSignal(last?.user ?? "neo4j");
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const hint = () => connectionHint(uri());

  const connect = async () => {
    try {
      await connectToNeo4j(uri(), username(), password());
      props.onClose();
    } catch {
      setError(t("connection.failed"));
    }
  };

  onClickOutside(
    () => popupRef,
    () => props.onClose()
  );

  return (
    <div
      ref={(el) => (popupRef = el)}
      class="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 w-80 bg-white/90 backdrop-blur-md border border-gray-300 rounded-xl shadow-xl p-5 animate-slide-up"
    >
      <Show when={isConnected()}>
        <div class="absolute top-2 right-2 w-3 h-3 rounded-full bg-green-500 border border-white" />
      </Show>
      <Show
        when={!isConnected()}
        fallback={
          <div>
            <p class="text-sm text-gray-700 mb-1 flex items-center gap-2">
              <Plug class="w-4 h-4" /> {connectionDetails()?.uri}
            </p>
            <p class="text-sm text-gray-600 mb-1 flex items-center gap-2">
              <User class="w-4 h-4" /> {connectionDetails()?.user}
            </p>
            <p class="text-sm text-gray-500 mb-3 flex items-center gap-2">
              <Server class="w-4 h-4" />{" "}
              {serverInfo()?.agent ?? t("connection.unknownServer")}
            </p>

            <Show when={databases().length > 0}>
              <label class="text-sm text-gray-700 mb-3 flex items-center gap-2">
                <Database class="w-4 h-4" />
                <span class="sr-only">{t("connection.database")}</span>
                <select
                  class="flex-1 px-2 py-1 rounded border border-gray-300 text-sm bg-white"
                  title={t("connection.database")}
                  value={currentDatabase() ?? ""}
                  onChange={(e) =>
                    selectDatabase(e.currentTarget.value || null)
                  }
                >
                  <option value="">{t("connection.defaultDatabase")}</option>
                  <For each={databases()}>
                    {(db) => (
                      <option value={db.name} disabled={db.status !== "online"}>
                        {db.name}
                        {db.isDefault ? " ★" : ""}
                        {db.status !== "online" ? ` (${db.status})` : ""}
                      </option>
                    )}
                  </For>
                </select>
              </label>
            </Show>

            <div class="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await disconnectNeo4j();
                }}
                class="flex items-center gap-1 text-red-600 hover:text-red-800 text-sm"
              >
                <LogOut class="w-4 h-4" /> {t("connection.disconnect")}
              </button>
            </div>
          </div>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <h3 class="text-sm font-semibold mb-3 text-gray-700">
            {t("connection.title")}
          </h3>
          <input
            class="w-full mb-2 px-3 py-2 rounded border border-gray-300 text-sm"
            placeholder={t("connection.uri")}
            aria-label={t("connection.uri")}
            value={uri()}
            onInput={(e) => setUri(e.currentTarget.value)}
          />
          <Show when={hint()}>
            {(kind) => (
              <p
                class="text-xs text-amber-700 mb-2"
                data-testid="connection-hint"
              >
                {t(`connection.hint.${kind()}`)}
              </p>
            )}
          </Show>
          <input
            class="w-full mb-2 px-3 py-2 rounded border border-gray-300 text-sm"
            placeholder={t("connection.user")}
            aria-label={t("connection.user")}
            autocomplete="username"
            value={username()}
            onInput={(e) => setUsername(e.currentTarget.value)}
          />
          <input
            type="password"
            class="w-full mb-3 px-3 py-2 rounded border border-gray-300 text-sm"
            placeholder={t("connection.password")}
            aria-label={t("connection.password")}
            autocomplete="current-password"
            value={password()}
            onInput={(e) => setPassword(e.currentTarget.value)}
          />

          {error() && <div class="text-red-600 text-sm mb-2">{error()}</div>}

          <div class="flex justify-end gap-2 text-sm">
            <button
              type="button"
              onClick={props.onClose}
              class="text-gray-500 hover:text-gray-700"
            >
              {t("connection.cancel")}
            </button>
            <button
              type="submit"
              class="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded"
            >
              {t("connection.connect")}
            </button>
          </div>
        </form>
      </Show>
    </div>
  );
};

export default Databases;
