import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  Show,
} from "solid-js";
import { useAppContext } from "../../AppContext";
import { getFullSchema, runCypherQuery } from "../../service/cypher";
import { currentDatabase, isConnected } from "../../store/connection";
import {
  addQueryToFavorites,
  isFavorite,
  removeQueryFromFavorites,
} from "../../store/favorites";
import { editorQuery } from "../../store/query";
import { useSetting } from "../../store/settings";
import type { CypherQueryResult } from "../../types/graphdata";
import type { DbSchema } from "../../types/schema";
import { useCypherAutocomplete } from "../../utils/editor/autocomplete";
import {
  cypherSupportReady,
  loadCypherSupport,
} from "../../utils/editor/cypherSupport";
import { highlightCypher } from "../../utils/editor/highlight";
import { autoDockPosition } from "../dialog/autoDockPosition";
import FloatingDialog from "../dialog/FloatingDialog";
import { Circle, Star, Timer, Workflow } from "../icons";
import AutocompleteBox from "./AutocompleteBox";
import ErrorBanner from "./ErrorBanner";
import "./CypherEditor.css";

const CypherEditor: Component<{
  onQueryResult: (result: CypherQueryResult) => void;
}> = (props) => {
  const { t } = useAppContext();

  let inputRef!: HTMLTextAreaElement;
  let highlightRef!: HTMLDivElement;
  let lineNumberRef!: HTMLDivElement;
  let autocompleteRef: HTMLDivElement | undefined;

  const [query, setQuery] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [schema, setSchema] = createSignal<DbSchema | null>(null);
  const [stats, setStats] = createSignal<{
    time: number;
    nodes: number;
    rels: number;
  } | null>(null);

  const autocomplete = useCypherAutocomplete(schema);
  const autocompleteSetting = useSetting("enableAutocomplete");
  const isCurrentFavorite = createMemo(() => isFavorite(query()));

  let suppressAutocomplete = false;
  // Plain copy of the text: minimizing or hiding the dialog recreates the
  // textarea, and the new one is filled from here.
  let currentText = "";

  // Load the schema for autocompletion on connect and when the database changes.
  createEffect(
    () => ({ connected: isConnected(), database: currentDatabase() }),
    ({ connected }) => {
      if (!connected) {
        setSchema(null);
        return;
      }
      getFullSchema()
        .then(setSchema)
        .catch((err) => {
          console.error("Fehler beim Laden des Schemas:", err);
          setError(t("errors.connectionFailed"));
        });
    }
  );

  // Start fetching the parser right away; repaint once it has arrived.
  void loadCypherSupport();
  createEffect(cypherSupportReady, (isReady) => {
    if (isReady && inputRef) syncHighlight();
  });

  const syncHighlight = () => {
    const code = inputRef.value;
    const cursor = inputRef.selectionStart;
    highlightRef.innerHTML = highlightCypher(code);
    updateLineNumbers(code);

    if (!autocompleteSetting.get() || suppressAutocomplete) {
      suppressAutocomplete = false;
      autocomplete.clearSuggestions();
      return;
    }

    if (code.length > 3) {
      autocomplete.updateSuggestions(code, cursor);
    } else {
      autocomplete.clearSuggestions();
    }
  };

  const updateLineNumbers = (code: string) => {
    const lines = code.split("\n").length || 1;
    lineNumberRef.innerHTML = Array.from(
      { length: lines },
      (_, i) => i + 1
    ).join("<br>");
  };

  const syncScroll = () => {
    highlightRef.scrollTop = inputRef.scrollTop;
    highlightRef.scrollLeft = inputRef.scrollLeft;
    lineNumberRef.scrollTop = inputRef.scrollTop;
  };

  /** Puts text into the textarea and the query signal at once. */
  const setEditorText = (text: string, cursor = text.length) => {
    currentText = text;
    inputRef.value = text;
    inputRef.selectionStart = inputRef.selectionEnd = cursor;
    setQuery(text);
    syncHighlight();
  };

  /**
   * Replaces a range the way typing would, so Ctrl+Z can undo it. Setting
   * `textarea.value` directly would wipe the browser's undo history.
   */
  const replaceRange = (start: number, end: number, text: string) => {
    inputRef.focus();
    inputRef.setSelectionRange(start, end);
    // Deprecated, but still the only way to keep the native undo stack.
    const done = document.execCommand("insertText", false, text);
    if (!done) {
      inputRef.setRangeText(text, start, end, "end");
      inputRef.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };

  const insertAutocomplete = (text: string) => {
    const cursor = inputRef.selectionStart;
    const before = inputRef.value.slice(0, cursor);
    const wordStart = cursor - (before.match(/\w+$/)?.[0].length ?? 0);
    autocomplete.clearSuggestions();
    suppressAutocomplete = true;
    replaceRange(wordStart, cursor, text);
  };

  // Reads of `query()` right after `setQuery()` still see the old value in
  // Solid 2, so the text to run is passed in explicitly.
  const executeQuery = async (text = query()) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);

    try {
      const result = await runCypherQuery(trimmed);
      setStats({
        time: result.executionTimeMs,
        nodes: result.nodeCount,
        rels: result.relationshipCount,
      });
      props.onQueryResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.unkonwnError"));
    } finally {
      setLoading(false);
    }
  };

  const runText = (text: string) => {
    suppressAutocomplete = true;
    setEditorText(text);
    executeQuery(text);
  };

  const toggleFavorite = () => {
    const trimmed = query().trim();
    if (!trimmed) return;
    if (isFavorite(trimmed)) removeQueryFromFavorites(trimmed);
    else addQueryToFavorites(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      executeQuery(inputRef.value);
      return;
    }

    const list = autocomplete.suggestions();
    if (!list.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      autocomplete.setSelectedIndex((i) => (i + 1) % list.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      autocomplete.setSelectedIndex((i) => (i - 1 + list.length) % list.length);
    } else if (e.key === "Enter") {
      const selected = list[autocomplete.selectedIndex()];
      if (selected) {
        e.preventDefault();
        insertAutocomplete(selected.label);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      autocomplete.clearSuggestions();
    }
  };

  // Queries picked from history or favorites run right away.
  createEffect(
    () => editorQuery(),
    (picked) => {
      if (picked && inputRef && inputRef.value !== picked) runText(picked);
    }
  );

  onSettled(() => {
    syncHighlight();
    const handleClickOutside = (e: MouseEvent) => {
      if (!autocompleteRef?.contains(e.target as Node)) {
        autocomplete.clearSuggestions();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  });

  return (
    <FloatingDialog
      title={t("cypher_editor.title")}
      initialPosition={autoDockPosition("top-right", { width: 600 })}
      initialSize={{ width: 600, height: 240 }}
      closable={false}
      minimizable
      draggable
      resizable
      trayable
    >
      <div class="editor-container relative">
        <button
          type="button"
          class="absolute top-0 left-10 z-10 text-sm"
          title={
            isCurrentFavorite()
              ? t("cypher_editor.removeFromFavorites")
              : t("cypher_editor.addToFavorits")
          }
          onClick={toggleFavorite}
        >
          <Star
            class={`w-5 h-5 transition ${
              isCurrentFavorite()
                ? "text-yellow-400 fill-yellow-400"
                : "text-gray-300 hover:text-yellow-400"
            }`}
          />
        </button>

        <div class="quick-query-buttons absolute top-2 right-2 flex gap-2 z-10">
          <button
            type="button"
            class="icon-btn"
            title={t("cypher_editor.showAllNodes")}
            onClick={() => runText("MATCH (n) RETURN n;")}
          >
            <Circle size={14} />
          </button>
          <button
            type="button"
            class="icon-btn"
            title={t("cypher_editor.showAllNodesWithRelation")}
            onClick={() =>
              runText(
                "MATCH (n) OPTIONAL MATCH (n)-[r]-(m) RETURN DISTINCT n, r, m;"
              )
            }
          >
            <Workflow size={14} />
          </button>
        </div>

        <Show when={autocomplete.suggestions().length > 0}>
          <div ref={(el) => (autocompleteRef = el)}>
            <AutocompleteBox
              suggestions={autocomplete.suggestions()}
              selectedIndex={autocomplete.selectedIndex()}
              onSelect={insertAutocomplete}
            />
          </div>
        </Show>

        <div class="line-numbers" ref={lineNumberRef}></div>
        <div class="highlight-layer" ref={highlightRef} aria-hidden="true" />

        <textarea
          class="editor-input"
          ref={(el) => {
            inputRef = el;
            el.value = currentText;
            highlightRef.innerHTML = highlightCypher(currentText);
            updateLineNumbers(currentText);
          }}
          onInput={() => {
            currentText = inputRef.value;
            setQuery(currentText);
            syncHighlight();
          }}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
          // Solid 2 drops `false` attributes, so the value must be a string.
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
        />

        <button
          type="button"
          class="btn execute-btn floating-btn"
          onClick={() => executeQuery(inputRef.value)}
          disabled={loading()}
        >
          {loading()
            ? t("cypher_editor.executing")
            : t("cypher_editor.execute")}
        </button>

        <Show when={stats()}>
          {(s) => (
            <div class="editor-status">
              <div title={t("cypher_editor.executionTime")}>
                <div class="flex items-center gap-1">
                  <Timer size={12} strokeWidth={1.0} />
                  <span>{s().time.toFixed(1)} ms</span>
                </div>
              </div>
              <div title={t("cypher_editor.nodes")}>
                <div class="flex items-center gap-1">
                  <Circle size={12} strokeWidth={1.0} />
                  <span>
                    {s().nodes} {t("cypher_editor.nodes")}
                  </span>
                </div>
              </div>
              <div title={t("cypher_editor.relations")}>
                <div class="flex items-center gap-1">
                  <Workflow size={12} strokeWidth={1.0} />
                  <span>
                    {s().rels} {t("cypher_editor.relations")}
                  </span>
                </div>
              </div>
            </div>
          )}
        </Show>
      </div>
      <Show when={error()}>{(msg) => <ErrorBanner message={msg()} />}</Show>
    </FloatingDialog>
  );
};

export default CypherEditor;
