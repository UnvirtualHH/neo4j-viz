import type { DbSchema } from "@neo4j-cypher/language-support";
import { createSignal } from "solid-js";
import { cypherSupport } from "./cypherSupport";

type Suggestion = {
  label: string;
  kind: string;
};

const CompletionKindMap: Record<number, string> = {
  3: "function",
  6: "variable",
  7: "label",
  10: "property",
  14: "keyword",
  15: "relationship",
  25: "type",
};

/** Suggestion state for the editor. `schema` is read on every update, so it may change. */
export function useCypherAutocomplete(
  schema: () => DbSchema | null | undefined
) {
  const [suggestions, setSuggestions] = createSignal<Suggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  /**
   * `prefix` is the word being typed: only suggestions that continue it are
   * offered, so a word typed in full leaves nothing for Enter to replace.
   */
  const updateSuggestions = (code: string, cursor: number, prefix = "") => {
    const currentSchema = schema();
    const support = cypherSupport();
    if (!code || cursor < 0 || !currentSchema || !support) {
      setSuggestions([]);
      return;
    }

    try {
      const rawItems = support.autocomplete(code, currentSchema, {
        caretPosition: cursor,
      });
      const typed = prefix.toLowerCase();
      const mappedItems = rawItems
        .map((item) => ({
          label: item.label,
          kind: CompletionKindMap[item.kind ?? -1] || "unknown",
        }))
        .filter((item) => {
          if (!typed) return true;
          const label = item.label.replace(/^[:`]+/, "").toLowerCase();
          return label.startsWith(typed) && label !== typed;
        });
      setSuggestions(mappedItems);
      setSelectedIndex(0);
    } catch (err) {
      console.warn("Autocomplete failed:", err);
      setSuggestions([]);
    }
  };

  const clearSuggestions = () => {
    setSuggestions([]);
  };

  return {
    suggestions,
    selectedIndex,
    setSelectedIndex,
    updateSuggestions,
    clearSuggestions,
  };
}
