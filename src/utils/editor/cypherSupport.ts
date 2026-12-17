import { createSignal } from "solid-js";

/**
 * The Cypher parser (@neo4j-cypher/language-support, built on ANTLR) is the
 * biggest dependency of the app. It is only needed for highlighting and
 * autocomplete, so it is loaded after startup instead of with the first
 * bundle. Until then the editor shows plain text.
 */
type CypherSupport = typeof import("./cypherParser");

let module: CypherSupport | null = null;
let loading: Promise<CypherSupport> | null = null;
const [ready, setReady] = createSignal(false);

export function loadCypherSupport(): Promise<CypherSupport> {
  loading ??= import("./cypherParser").then((m) => {
    module = m;
    setReady(true);
    return m;
  });
  return loading;
}

/** The loaded module, or null while it is still on its way. */
export function cypherSupport(): CypherSupport | null {
  if (!module) void loadCypherSupport();
  return module;
}

/** Reactive: true once the parser is available. */
export const cypherSupportReady = ready;
