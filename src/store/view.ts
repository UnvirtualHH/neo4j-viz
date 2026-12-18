/**
 * What the graph shows right now, for whoever needs it outside the graph
 * (the backup of the current view). The graph registers a reader; the
 * answer is taken when asked, not kept up to date.
 */

export type ViewContent = {
  /** Element ids. */
  nodes: string[];
  relationships: string[];
  labels: string[];
};

const empty: ViewContent = { nodes: [], relationships: [], labels: [] };

let reader: (() => ViewContent) | null = null;

/** Registers the graph's reader; returns the cleanup. */
export function provideView(read: () => ViewContent): () => void {
  reader = read;
  return () => {
    if (reader === read) reader = null;
  };
}

export function currentView(): ViewContent {
  return reader?.() ?? empty;
}
