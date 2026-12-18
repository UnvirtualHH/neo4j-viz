import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { type ServerKind, serverKind } from "../../service/backup";
import { connectionDetails, isConnected } from "../../store/connection";
import {
  backupCommands,
  type Edition,
  type Setup,
  type Shell,
  type Step,
} from "../../utils/backup/commands";
import { CodeBlock, field, Note, Section } from "./parts";

const setups: Setup[] = ["compose", "docker", "service", "archive", "aura"];
const shells: Shell[] = ["bash", "powershell"];

const today = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** A first guess at the setup, from the address the app connects to. */
function guessSetup(uri: string | undefined): Setup {
  if (!uri) return "compose";
  if (uri.includes(".databases.neo4j.io")) return "aura";
  return /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(uri)
    ? "compose"
    : "service";
}

const defaultFolder = (setup: Setup) =>
  setup === "service" ? "/var/backups/neo4j" : "backups";

const CommandsPanel = (props: { database: string }) => {
  const { t } = useAppContext();
  const uri = connectionDetails()?.uri;
  const [kind, setKind] = createSignal<ServerKind | null>(null);
  const [setup, setSetupRaw] = createSignal<Setup>(guessSetup(uri));
  const [shell, setShell] = createSignal<Shell>(
    navigator.userAgent.includes("Windows") ? "powershell" : "bash"
  );
  const [edition, setEdition] = createSignal<Edition>("community");
  const [service, setService] = createSignal("neo4j");
  const [database, setDatabase] = createSignal(props.database);
  const [folder, setFolder] = createSignal(defaultFolder(setup()));
  const [stamp, setStamp] = createSignal(today());

  const setSetup = (next: Setup) => {
    // Keep a folder the person typed; swap only the default.
    if (folder() === defaultFolder(setup())) setFolder(defaultFolder(next));
    setSetupRaw(next);
  };

  onSettled(() => {
    if (!isConnected()) return;
    serverKind()
      .then((found) => {
        setKind(found);
        setEdition(found.edition);
      })
      .catch(() => {});
  });

  // Service installs are Linux only: Bash.
  const effectiveShell = () => (setup() === "service" ? "bash" : shell());

  const plan = createMemo(() =>
    backupCommands({
      setup: setup(),
      shell: effectiveShell(),
      edition: edition(),
      version: kind()?.version || "5.26",
      database: database().trim() || "neo4j",
      service: service().trim() || "neo4j",
      folder: folder().trim() || defaultFolder(setup()),
      stamp: stamp().trim() || today(),
      uri,
    })
  );

  const label = "block text-xs text-gray-600";

  const Steps = (p: { steps: Step[] }) => (
    <ol class="list-decimal list-outside ml-5 space-y-2">
      <For each={p.steps}>
        {(step) => (
          <li class="text-sm text-gray-800">
            <p class="mb-1">
              {t(`backup.commands.steps.${step.say}`, step.values ?? {})}
            </p>
            <Show when={step.command}>
              {(command) => (
                <>
                  <Show when={step.lang === "cypher"}>
                    <p class="text-xs text-gray-500 mb-1">
                      {t("backup.commands.cypher")}
                    </p>
                  </Show>
                  <CodeBlock code={command()} />
                </>
              )}
            </Show>
          </li>
        )}
      </For>
    </ol>
  );

  return (
    <div>
      <p class="text-sm text-gray-700 mb-3">{t("backup.commands.intro")}</p>
      <Show when={kind()}>
        {(k) => (
          <p class="text-xs text-gray-500 mb-3" data-testid="server-kind">
            {t("backup.commands.detected", {
              version: k().version,
              edition: t(`backup.commands.editions.${k().edition}`),
            })}
          </p>
        )}
      </Show>

      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mb-4">
        <label class={label}>
          {t("backup.commands.setup")}
          <select
            class={`${field} mt-0.5`}
            value={setup()}
            onChange={(e) => setSetup(e.currentTarget.value as Setup)}
          >
            <For each={setups}>
              {(s) => (
                <option value={s}>{t(`backup.commands.setups.${s}`)}</option>
              )}
            </For>
          </select>
        </label>
        <Show when={setup() !== "service" && setup() !== "aura"}>
          <label class={label}>
            {t("backup.commands.shell")}
            <select
              class={`${field} mt-0.5`}
              value={shell()}
              onChange={(e) => setShell(e.currentTarget.value as Shell)}
            >
              <For each={shells}>
                {(s) => (
                  <option value={s}>{t(`backup.commands.shells.${s}`)}</option>
                )}
              </For>
            </select>
          </label>
        </Show>
        <Show when={setup() !== "aura"}>
          <label class={label}>
            {t("backup.commands.edition")}
            <select
              class={`${field} mt-0.5`}
              value={edition()}
              onChange={(e) => setEdition(e.currentTarget.value as Edition)}
            >
              <option value="community">
                {t("backup.commands.editions.community")}
              </option>
              <option value="enterprise">
                {t("backup.commands.editions.enterprise")}
              </option>
            </select>
          </label>
        </Show>
        <Show when={setup() === "compose" || setup() === "docker"}>
          <label class={label}>
            {setup() === "compose"
              ? t("backup.commands.serviceCompose")
              : t("backup.commands.serviceDocker")}
            <input
              class={`${field} mt-0.5 font-mono`}
              value={service()}
              onInput={(e) => setService(e.currentTarget.value)}
            />
          </label>
        </Show>
        <label class={label}>
          {t("backup.commands.database")}
          <input
            class={`${field} mt-0.5 font-mono`}
            value={database()}
            onInput={(e) => setDatabase(e.currentTarget.value)}
          />
        </label>
        <label class={label}>
          {t("backup.commands.folder")}
          <input
            class={`${field} mt-0.5 font-mono`}
            value={folder()}
            onInput={(e) => setFolder(e.currentTarget.value)}
          />
        </label>
        <label class={label}>
          {t("backup.commands.stamp")}
          <input
            class={`${field} mt-0.5 font-mono`}
            value={stamp()}
            onInput={(e) => setStamp(e.currentTarget.value)}
          />
        </label>
      </div>

      <For each={plan().notes}>
        {(note) => (
          <Note tone={note === "version4" ? "warn" : "info"}>
            {t(`backup.commands.notes.${note}`)}
          </Note>
        )}
      </For>

      <Show when={plan().backup.length > 0}>
        <Section title={t("backup.commands.backupTitle")}>
          <Steps steps={plan().backup} />
        </Section>
        <Section title={t("backup.commands.restoreTitle")}>
          <Steps steps={plan().restore} />
        </Section>
      </Show>
    </div>
  );
};

export default CommandsPanel;
