/**
 * Commands for a real backup on the server, which the app itself cannot
 * do over Bolt: `neo4j-admin` needs the database files. The wizard shows
 * these to copy. Texts are i18n keys under "backup.commands".
 */

export type Setup = "compose" | "docker" | "service" | "archive" | "aura";
export type Shell = "bash" | "powershell";
export type Edition = "community" | "enterprise";

export type CommandOptions = {
  setup: Setup;
  shell: Shell;
  edition: Edition;
  /** Server version, e.g. "5.26.35" or "2025.06.0". */
  version: string;
  database: string;
  /** docker-compose service or container name. */
  service: string;
  /** Folder on the machine (or server) that holds the backups. */
  folder: string;
  /** Subfolder for one backup, e.g. the date. */
  stamp: string;
  /** Connection URI, for uploading to Aura. */
  uri?: string;
};

export type StepKey =
  | "stop"
  | "start"
  | "mkdir"
  | "dump"
  | "load"
  | "mountCompose"
  | "mountDocker"
  | "backup"
  | "stopDatabase"
  | "restore"
  | "startDatabase"
  | "auraSnapshot"
  | "auraDownload"
  | "auraRestore"
  | "auraUpload";

export type NoteKey =
  | "offline"
  | "online"
  | "system"
  | "permissions"
  | "desktop"
  | "aura"
  | "version4";

export type Step = {
  /** i18n key of the explanation, under "backup.commands.steps". */
  say: StepKey;
  values?: Record<string, string>;
  command?: string;
  /** Cypher runs in the app or Neo4j Browser, the rest in a terminal. */
  lang?: "shell" | "cypher" | "yaml";
};

export type CommandPlan = {
  backup: Step[];
  restore: Step[];
  /** i18n keys under "backup.commands.notes". */
  notes: NoteKey[];
};

/** Docker image tag for the server's version: "5.26" or "5.26-enterprise". */
export function imageTag(version: string, edition: Edition): string {
  const [major, minor] = version.split(".");
  const tag = minor ? `${major}.${minor}` : major || "5";
  return edition === "enterprise" ? `${tag}-enterprise` : tag;
}

/** Quotes a word for the shell when it needs it. */
export function quote(text: string, shell: Shell): string {
  if (/^[\w.\-/:]+$/.test(text)) return text;
  return shell === "bash"
    ? `'${text.replaceAll("'", `'\\''`)}'`
    : `'${text.replaceAll("'", "''")}'`;
}

const isAbsolute = (path: string) =>
  path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path);

/** The host folder as Docker wants it in -v: absolute. */
function hostPath(folder: string, shell: Shell): string {
  if (isAbsolute(folder)) return folder;
  const rel = folder.replace(/^\.\//, "");
  return shell === "bash" ? `$(pwd)/${rel}` : `\${PWD}/${rel}`;
}

const join = (...parts: string[]) =>
  parts
    .map((p, i) => (i ? p.replace(/^\/+/, "") : p.replace(/\/+$/, "")))
    .join("/");

function mkdir(path: string, shell: Shell): string {
  return shell === "bash"
    ? `mkdir -p ${quote(path, shell)}`
    : `New-Item -ItemType Directory -Force ${quote(path, shell)} | Out-Null`;
}

export function backupCommands(o: CommandOptions): CommandPlan {
  const [major] = o.version.split(".").map(Number);
  if (major && major < 5) {
    return { backup: [], restore: [], notes: ["version4"] };
  }
  if (o.setup === "aura") return aura(o);
  return o.edition === "enterprise" ? enterprise(o) : community(o);
}

/** Community: only offline dump and load, so the server stops meanwhile. */
function community(o: CommandOptions): CommandPlan {
  const { shell } = o;
  const db = quote(o.database, shell);
  const name = quote(o.service, shell);
  const target = join(o.folder, o.stamp);
  const notes: NoteKey[] = ["offline", "system"];

  let stop: string;
  let start: string;
  let admin: (args: string) => string;
  let dir: string;
  switch (o.setup) {
    case "compose": {
      stop = `docker compose stop ${name}`;
      start = `docker compose start ${name}`;
      const mount = `"${hostPath(o.folder, shell)}:/backups"`;
      admin = (args) =>
        `docker compose run --rm --no-deps -v ${mount} ${name} neo4j-admin ${args}`;
      dir = join("/backups", o.stamp);
      if (shell === "bash") notes.push("permissions");
      break;
    }
    case "docker": {
      stop = `docker stop ${name}`;
      start = `docker start ${name}`;
      const mount = `"${hostPath(o.folder, shell)}:/backups"`;
      admin = (args) =>
        `docker run --rm --volumes-from ${name} -v ${mount} neo4j:${imageTag(o.version, o.edition)} neo4j-admin ${args}`;
      dir = join("/backups", o.stamp);
      if (shell === "bash") notes.push("permissions");
      break;
    }
    case "service":
      stop = "sudo systemctl stop neo4j";
      start = "sudo systemctl start neo4j";
      admin = (args) => `sudo -u neo4j neo4j-admin ${args}`;
      dir = target;
      break;
    default:
      if (shell === "bash") {
        stop = `"$NEO4J_HOME/bin/neo4j" stop`;
        start = `"$NEO4J_HOME/bin/neo4j" start`;
        admin = (args) => `"$NEO4J_HOME/bin/neo4j-admin" ${args}`;
      } else {
        stop = `& "$env:NEO4J_HOME\\bin\\neo4j.bat" stop`;
        start = `& "$env:NEO4J_HOME\\bin\\neo4j.bat" start`;
        admin = (args) => `& "$env:NEO4J_HOME\\bin\\neo4j-admin.bat" ${args}`;
      }
      dir = target;
      notes.push("desktop");
  }
  const qdir = quote(dir, shell);
  const makeDir =
    o.setup === "service"
      ? `sudo mkdir -p ${quote(target, shell)} && sudo chown neo4j:neo4j ${quote(target, shell)}`
      : mkdir(target, shell);

  return {
    backup: [
      { say: "stop", command: stop, lang: "shell" },
      {
        say: "mkdir",
        values: { folder: target },
        command: makeDir,
        lang: "shell",
      },
      {
        say: "dump",
        values: { database: o.database },
        command: admin(`database dump ${db} --to-path=${qdir}`),
        lang: "shell",
      },
      { say: "start", command: start, lang: "shell" },
    ],
    restore: [
      { say: "stop", command: stop, lang: "shell" },
      {
        say: "load",
        values: { database: o.database, folder: target },
        command: admin(
          `database load ${db} --from-path=${qdir} --overwrite-destination=true`
        ),
        lang: "shell",
      },
      { say: "start", command: start, lang: "shell" },
    ],
    notes,
  };
}

/** Enterprise: online backup; restore with the database stopped. */
function enterprise(o: CommandOptions): CommandPlan {
  const { shell } = o;
  const db = quote(o.database, shell);
  const name = quote(o.service, shell);
  const target = join(o.folder, o.stamp);
  const inContainer = o.setup === "compose" || o.setup === "docker";
  const dir = inContainer ? join("/backups", o.stamp) : target;
  const admin = (args: string) => {
    switch (o.setup) {
      case "compose":
        return `docker compose exec ${name} neo4j-admin ${args}`;
      case "docker":
        return `docker exec ${name} neo4j-admin ${args}`;
      case "service":
        return `sudo -u neo4j neo4j-admin ${args}`;
      default:
        return shell === "bash"
          ? `"$NEO4J_HOME/bin/neo4j-admin" ${args}`
          : `& "$env:NEO4J_HOME\\bin\\neo4j-admin.bat" ${args}`;
    }
  };
  const cypherName = `\`${o.database.replaceAll("`", "``")}\``;
  // The asterisk is for neo4j-admin, not the shell: always in quotes.
  const artifacts = `'${join(dir, `${o.database}*.backup`).replaceAll("'", "")}'`;
  const mountStep: Step[] = inContainer
    ? [
        {
          say:
            o.setup === "compose"
              ? ("mountCompose" as const)
              : ("mountDocker" as const),
          values: { folder: o.folder },
          command:
            o.setup === "compose"
              ? `    volumes:\n      - ./${o.folder.replace(/^\.\//, "")}:/backups`
              : `-v "${hostPath(o.folder, shell)}:/backups"`,
          lang: o.setup === "compose" ? "yaml" : "shell",
        },
      ]
    : [];
  return {
    backup: [
      ...mountStep,
      {
        say: "backup",
        values: { database: o.database },
        command: admin(`database backup ${db} --to-path=${quote(dir, shell)}`),
        lang: "shell",
      },
    ],
    restore: [
      {
        say: "stopDatabase",
        command: `STOP DATABASE ${cypherName};`,
        lang: "cypher",
      },
      {
        say: "restore",
        values: { database: o.database, folder: target },
        command: admin(
          `database restore --from-path=${artifacts} --overwrite-destination=true ${db}`
        ),
        lang: "shell",
      },
      {
        say: "startDatabase",
        command: `START DATABASE ${cypherName};`,
        lang: "cypher",
      },
    ],
    notes: ["online", "system"],
  };
}

/** Aura: snapshots in the console; a local dump can be uploaded. */
function aura(o: CommandOptions): CommandPlan {
  const target = join(o.folder, o.stamp);
  const uri = o.uri ?? "neo4j+s://<id>.databases.neo4j.io";
  return {
    backup: [{ say: "auraSnapshot" }, { say: "auraDownload" }],
    restore: [
      { say: "auraRestore" },
      {
        say: "auraUpload",
        values: { folder: target },
        command: `neo4j-admin database upload ${quote(o.database, o.shell)} --from-path=${quote(target, o.shell)} --to-uri=${uri} --overwrite-destination=true`,
        lang: "shell",
      },
    ],
    notes: ["aura"],
  };
}
