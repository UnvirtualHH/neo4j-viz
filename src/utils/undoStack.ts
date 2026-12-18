/** One step that can be taken back, with a short text for the notice. */
export type UndoStep = {
  label: string;
  undo: () => Promise<void>;
};

/**
 * The last changes made in the graph, newest last, to take back with
 * Ctrl+Z.
 *
 * Taking back a deletion creates the element again, and Neo4j gives it a
 * new id. `rename` records that, and `resolve` follows such renames, so
 * older steps still find "their" node or relationship.
 */
export function createUndoStack(limit = 30) {
  const steps: UndoStep[] = [];
  const renamed = new Map<string, string>();

  return {
    push(step: UndoStep) {
      steps.push(step);
      if (steps.length > limit) steps.shift();
    },
    /** Removes and returns the newest step. */
    pop(): UndoStep | undefined {
      return steps.pop();
    },
    get size() {
      return steps.length;
    },
    rename(oldId: string, newId: string) {
      if (oldId !== newId) renamed.set(oldId, newId);
    },
    /** The id an element has now, after any renames. */
    resolve(id: string): string {
      let current = id;
      const seen = new Set<string>();
      while (renamed.has(current) && !seen.has(current)) {
        seen.add(current);
        current = renamed.get(current) as string;
      }
      return current;
    },
    clear() {
      steps.length = 0;
      renamed.clear();
    },
  };
}

export type UndoStack = ReturnType<typeof createUndoStack>;
