/**
 * Why a connection may fail before it is even tried: a page served over
 * HTTPS (GitHub Pages, a reverse proxy) may only open encrypted
 * WebSockets, so `bolt://` and `neo4j://` to another machine are blocked
 * by the browser. Local servers are an exception browsers make, though
 * some ask the user first.
 */

export type ConnectionHint = "needsTls" | "localFromHttps" | null;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function connectionHint(
  uri: string,
  page: { protocol: string } = window.location
): ConnectionHint {
  if (page.protocol !== "https:") return null;
  const match = /^\s*(bolt|neo4j)(\+s|\+ssc)?:\/\/(\[[^\]]+\]|[^/:?#]+)/i.exec(
    uri
  );
  if (!match || match[2]) return null;
  const host = match[3].toLowerCase();
  return LOCAL_HOSTS.has(host) || host.endsWith(".localhost")
    ? "localFromHttps"
    : "needsTls";
}
