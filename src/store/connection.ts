import neo4j, {
  type Driver,
  type ServerInfo,
  type Session,
} from "neo4j-driver";
import { createSignal } from "solid-js";

export type ConnectionDetails = { uri: string; user: string };

/** URI and user name survive browser restarts. */
const DETAILS_KEY = "neo4j-connection-details";
/** The password lives only as long as the browser tab (sessionStorage). */
const SESSION_KEY = "neo4j-connection-session";
/** Old format that stored the password in localStorage. Removed on startup. */
const LEGACY_KEY = "neo4j-connection";
/** Last chosen database per server URI. */
const DATABASE_KEY = "neo4j-database";

export type DatabaseInfo = { name: string; isDefault: boolean; status: string };

const [driverInstance, setDriverInstance] = createSignal<Driver | null>(null);
const [isConnected, setIsConnected] = createSignal(false);
const [serverInfo, setServerInfo] = createSignal<ServerInfo | null>(null);
const [connectionDetails, setConnectionDetails] =
  createSignal<ConnectionDetails | null>(null);
const [databases, setDatabases] = createSignal<DatabaseInfo[]>([]);
/** null = the server's default database. */
const [currentDatabase, setCurrentDatabase] = createSignal<string | null>(null);

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Last used URI and user, to prefill the connection form. */
export function lastConnectionDetails(): ConnectionDetails | null {
  return readJson<ConnectionDetails>(localStorage, DETAILS_KEY);
}

function resetState() {
  setDriverInstance(null);
  setServerInfo(null);
  setConnectionDetails(null);
  setDatabases([]);
  setCurrentDatabase(null);
  setIsConnected(false);
}

/**
 * A session on the chosen database. Callers must close it. `READ` sends
 * the work to a reader in a cluster; the default allows writes.
 */
export function openSession(mode: "READ" | "WRITE" = "WRITE"): Session {
  const driver = driverInstance();
  if (!driver) throw new Error("Keine Verbindung zur Datenbank");
  const database = currentDatabase();
  return driver.session({
    ...(database ? { database } : {}),
    defaultAccessMode:
      mode === "READ" ? neo4j.session.READ : neo4j.session.WRITE,
  });
}

/**
 * Lists the databases the user can see. Old servers or missing privileges
 * leave the list empty; queries then go to the default database.
 */
async function loadDatabases(driver: Driver): Promise<DatabaseInfo[]> {
  const session = driver.session({ database: "system" });
  try {
    const result = await session.run("SHOW DATABASES");
    const seen = new Map<string, DatabaseInfo>();
    for (const record of result.records) {
      const name = String(record.get("name"));
      if (name === "system" || seen.has(name)) continue;
      const keys = record.keys;
      const isDefault =
        (keys.includes("home") && record.get("home") === true) ||
        (keys.includes("default") && record.get("default") === true);
      const status = keys.includes("currentStatus")
        ? String(record.get("currentStatus"))
        : "online";
      seen.set(name, { name, isDefault, status });
    }
    return [...seen.values()];
  } catch {
    return [];
  } finally {
    await session.close();
  }
}

function storedDatabase(uri: string): string | null {
  return (
    readJson<Record<string, string>>(localStorage, DATABASE_KEY)?.[uri] ?? null
  );
}

export function selectDatabase(name: string | null) {
  setCurrentDatabase(name);
  const uri = connectionDetails()?.uri;
  if (!uri) return;
  const all =
    readJson<Record<string, string>>(localStorage, DATABASE_KEY) ?? {};
  if (name) all[uri] = name;
  else delete all[uri];
  localStorage.setItem(DATABASE_KEY, JSON.stringify(all));
}

export async function connectToNeo4j(
  uri: string,
  user: string,
  password: string
) {
  const newDriver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  try {
    const info = await newDriver.getServerInfo();

    const dbs = await loadDatabases(newDriver);
    const remembered = storedDatabase(uri);

    await driverInstance()?.close();
    setDriverInstance(newDriver);
    setServerInfo(info);
    setConnectionDetails({ uri, user });
    setDatabases(dbs);
    setCurrentDatabase(
      remembered && dbs.some((db) => db.name === remembered) ? remembered : null
    );
    setIsConnected(true);

    localStorage.setItem(DETAILS_KEY, JSON.stringify({ uri, user }));
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ uri, user, password })
    );
  } catch (err) {
    await newDriver.close();
    resetState();
    throw err;
  }
}

/** Reconnects after a page reload within the same tab. */
export async function restoreNeo4jConnection() {
  localStorage.removeItem(LEGACY_KEY);

  const session = readJson<ConnectionDetails & { password: string }>(
    sessionStorage,
    SESSION_KEY
  );
  if (!session) return;

  try {
    await connectToNeo4j(session.uri, session.user, session.password);
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
  }
}

export async function disconnectNeo4j() {
  sessionStorage.removeItem(SESSION_KEY);
  const driver = driverInstance();
  resetState();
  await driver?.close();
}

export {
  connectionDetails,
  currentDatabase,
  databases,
  driverInstance,
  isConnected,
  serverInfo,
};
