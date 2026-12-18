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
  let mirrorRef!: HTMLDivElement;
  let containerRef!: HTMLDivElement;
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

    // Suggest only while a word is being typed (or right after ":" for a
    // label). Otherwise Enter after a space or a line break would pick a
    // suggestion instead of starting a new line.
    const before = code.slice(0, cursor);
    const word = before.match(/\w+$/)?.[0] ?? "";
    if (word || before.endsWith(":")) {
      autocomplete.updateSuggestions(code, cursor, word);
    } else {
      autocomplete.clearSuggestions();
    }
  };

  /**
   * Measures each line as it wraps (in a hidden copy of the text), gives
   * every line number the height of its line and tells the layout how tall
   * the text is, so the editor can grow with it.
   */
  const updateLineNumbers = (code: string) => {
    if (!mirrorRef) return;
    const lines = code.split("\n");
    // The textarea's own width, without a scrollbar, decides the wrapping.
    mirrorRef.style.width = `${inputRef?.clientWidth || mirrorRef.parentElement?.clientWidth || 0}px`;
    mirrorRef.replaceChildren(
      ...lines.map((line) => {
        const div = document.createElement("div");
        // An empty line still takes one line of height.
        div.textContent = line || "\u200b";
        return div;
      })
    );
    const heights = [...mirrorRef.children].map(
      (child) => (child as HTMLElement).offsetHeight
    );
    lineNumberRef.replaceChildren(
      ...heights.map((height, i) => {
        const div = document.createElement("div");
        div.textContent = String(i + 1);
        div.style.height = `${height}px`;
        return div;
      })
    );
    const pad = Number.parseFloat(getComputedStyle(mirrorRef).paddingTop) || 0;
    const text = heights.reduce((sum, height) => sum + height, 0);
    // Text, padding above and below, and the 1px border on each side.
    containerRef?.style.setProperty(
      "--content-height",
      `${text + pad * 2 + 2}px`
    );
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

  // Measures again whenever the editor box appears or changes size: a wider
  // or narrower dialog wraps lines differently, and a box recreated after
  // minimizing can only be measured once it is on the page.
  const resize = new ResizeObserver(() => {
    if (inputRef?.isConnected) updateLineNumbers(inputRef.value);
  });

  onSettled(() => {
    syncHighlight();
    const handleClickOutside = (e: MouseEvent) => {
      if (!autocompleteRef?.contains(e.target as Node)) {
        autocomplete.clearSuggestions();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      resize.disconnect();
      document.removeEventListener("mousedown", handleClickOutside);
    };
  });

  return (
    <FloatingDialog
      title={t("cypher_editor.title")}
      initialPosition={autoDockPosition("top-right", { width: 600 })}
      initialSize={{ width: 600, height: 240 }}
      fitHeight
      closable={false}
      minimizable
      draggable
      resizable
      trayable
    >
      <div
        class="editor-container"
        ref={(el) => {
          if (containerRef) resize.unobserve(containerRef);
          containerRef = el;
          resize.observe(el);
        }}
      >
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
        <div class="editor-mirror" ref={mirrorRef} aria-hidden="true" />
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
      </div>

      <div class="editor-footer">
        <button
          type="button"
          class="shrink-0"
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
                : "text-gray-400 hover:text-yellow-400"
            }`}
          />
        </button>

        <div class="editor-status">
          <Show when={stats()}>
            {(s) => (
              <>
                <span
                  class="flex items-center gap-1"
                  title={t("cypher_editor.executionTime")}
                >
                  <Timer size={12} strokeWidth={1.0} />
                  {s().time.toFixed(1)} ms
                </span>
                <span
                  class="flex items-center gap-1"
                  title={t("cypher_editor.nodes")}
                >
                  <Circle size={12} strokeWidth={1.0} />
                  {s().nodes} {t("cypher_editor.nodes")}
                </span>
                <span
                  class="flex items-center gap-1"
                  title={t("cypher_editor.relations")}
                >
                  <Workflow size={12} strokeWidth={1.0} />
                  {s().rels} {t("cypher_editor.relations")}
                </span>
              </>
            )}
          </Show>
        </div>

        <div class="quick-query-buttons ml-auto flex gap-2 shrink-0">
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

        <button
          type="button"
          class="btn execute-btn shrink-0"
          title={t("cypher_editor.runHint")}
          onClick={() => executeQuery(inputRef.value)}
          disabled={loading()}
        >
          {loading()
            ? t("cypher_editor.executing")
            : t("cypher_editor.execute")}
        </button>
      </div>
      <Show when={error()}>{(msg) => <ErrorBanner message={msg()} />}</Show>
    </FloatingDialog>
  );
};

export default CypherEditor;
