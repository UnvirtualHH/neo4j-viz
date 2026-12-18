import type { DbSchema, signatureHelp } from "@neo4j-cypher/language-support";
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  lazy,
  onSettled,
  Show,
} from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  assessQuery,
  getCypherMethods,
  getFullSchema,
  runCypherQuery,
} from "../../service/cypher";
import {
  currentDatabase,
  databases,
  isConnected,
} from "../../store/connection";
import {
  addQueryToFavorites,
  isFavorite,
  removeQueryFromFavorites,
} from "../../store/favorites";
import { editorQuery } from "../../store/query";
import { useSetting } from "../../store/settings";
import type { CypherQueryResult } from "../../types/graphdata";
import { useCypherAutocomplete } from "../../utils/editor/autocomplete";
import type { LintMark } from "../../utils/editor/cypherLint";
import {
  cypherSupport,
  cypherSupportReady,
  loadCypherSupport,
} from "../../utils/editor/cypherSupport";
import { highlightCypher, lintLayerHtml } from "../../utils/editor/highlight";
import { isRisky, type QueryRisk } from "../../utils/queryRisk";
import { autoDockPosition } from "../dialog/autoDockPosition";
import FloatingDialog from "../dialog/FloatingDialog";
import { Circle, Star, Timer, WandSparkles, Workflow } from "../icons";
import AutocompleteBox from "./AutocompleteBox";
import ErrorBanner from "./ErrorBanner";
import "./CypherEditor.css";
import type { RiskDecision } from "./RiskDialog";

// Shown rarely: loaded when needed, with the backup code it brings.
const RiskDialog = lazy(() => import("./RiskDialog"));

/** Asked about in this browser session already: don't ask again. */
const QUIET_KEY = "neo4j-viz-risk-quiet";
const confirmed = new Set<string>();

const CypherEditor: Component<{
  onQueryResult: (result: CypherQueryResult) => void;
}> = (props) => {
  const { t } = useAppContext();

  let inputRef!: HTMLTextAreaElement;
  let highlightRef!: HTMLDivElement;
  let lintRef!: HTMLDivElement;
  let lineNumberRef!: HTMLDivElement;
  let mirrorRef!: HTMLDivElement;
  let containerRef!: HTMLDivElement;
  let autocompleteRef: HTMLDivElement | undefined;

  const [query, setQuery] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [schema, setSchema] = createSignal<DbSchema | null>(null);
  /** Problems found while typing, and the parameter hint at the caret. */
  const [marks, setMarks] = createSignal<LintMark[]>([]);
  const [signature, setSignature] = createSignal<{
    label: string;
    /** Where the active parameter is within `label`, if any. */
    active?: [number, number];
    parameterDoc?: string;
    doc?: string;
  } | null>(null);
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
      // Functions and procedures add parameter hints and flag unknown
      // names; without them (older Neo4j, missing rights) the rest works.
      Promise.all([getFullSchema(), getCypherMethods().catch(() => ({}))])
        .then(([base, methods]) => {
          setSchema({ ...base, ...methods });
          scheduleLint();
        })
        .catch((err) => {
          console.error("Fehler beim Laden des Schemas:", err);
          setError(t("errors.connectionFailed"));
        });
    }
  );

  // Start fetching the parser right away; repaint once it has arrived.
  void loadCypherSupport();
  createEffect(cypherSupportReady, (isReady) => {
    if (isReady && inputRef) {
      syncHighlight();
      scheduleLint();
    }
  });

  // ---------- problems and parameter hints ----------

  let lintTimer: ReturnType<typeof setTimeout> | undefined;
  /** Checks the query a moment after typing stops, not on every key. */
  const scheduleLint = () => {
    clearTimeout(lintTimer);
    lintTimer = setTimeout(runLint, 400);
  };

  const runLint = () => {
    const support = cypherSupport();
    const code = inputRef?.value ?? currentText;
    let found: LintMark[] = [];
    if (support && code.trim()) {
      try {
        found = support.lintSyntax(code, schema() ?? {});
      } catch (err) {
        console.warn("Lint failed:", err);
      }
    }
    setMarks(found);
    // Painted from `found`: in Solid 2 `marks()` still has the old list here.
    paintMarks(found);
  };

  const paintMarks = (list: readonly LintMark[] = marks()) => {
    if (!lintRef) return;
    lintRef.innerHTML = list.length
      ? lintLayerHtml(inputRef?.value ?? currentText, list)
      : "";
  };

  /** Errors before warnings: the line under the text shows the worst first. */
  const shownMarks = createMemo(() =>
    [...marks()].sort(
      (a, b) =>
        Number(a.severity !== "error") - Number(b.severity !== "error") ||
        a.start - b.start
    )
  );

  const markText = (mark: LintMark) =>
    mark.code === "unexpected"
      ? t("cypher_editor.lint.unexpected", { token: mark.token ?? "" })
      : mark.code === "incomplete"
        ? t("cypher_editor.lint.incomplete")
        : (mark.message ?? "");

  /** Puts the caret on a problem, for a click on its message. */
  const goToMark = (mark: LintMark) => {
    inputRef.focus();
    inputRef.setSelectionRange(mark.start, Math.max(mark.start, mark.end));
  };

  /** The function or procedure call around the caret, with its parameters. */
  const updateSignature = () => {
    const support = cypherSupport();
    const currentSchema = schema();
    if (!support || !currentSchema?.functions || !inputRef) {
      setSignature(null);
      return;
    }
    let help: ReturnType<typeof signatureHelp>;
    try {
      help = support.signatureHelp(inputRef.value, currentSchema, {
        caretPosition: inputRef.selectionStart,
      });
    } catch {
      setSignature(null);
      return;
    }
    const info = help.signatures[help.activeSignature ?? 0];
    if (!info) {
      setSignature(null);
      return;
    }
    const param = info.parameters?.[help.activeParameter ?? 0];
    const paramLabel = typeof param?.label === "string" ? param.label : "";
    const open = info.label.indexOf("(");
    const at = paramLabel ? info.label.indexOf(paramLabel, open) : -1;
    const docText = (doc: unknown) =>
      typeof doc === "string"
        ? doc
        : doc && typeof doc === "object" && "value" in doc
          ? String((doc as { value: unknown }).value)
          : undefined;
    setSignature({
      label: info.label,
      active: at >= 0 ? [at, at + paramLabel.length] : undefined,
      parameterDoc: docText(param?.documentation),
      doc: docText(info.documentation),
    });
  };

  const syncHighlight = () => {
    const code = inputRef.value;
    const cursor = inputRef.selectionStart;
    highlightRef.innerHTML = highlightCypher(code);
    updateLineNumbers(code);
    // Old marks would sit under the wrong characters until the next check.
    if (marks().length) {
      setMarks([]);
      paintMarks([]);
    }
    scheduleLint();
    updateSignature();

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
    lintRef.scrollTop = inputRef.scrollTop;
    lintRef.scrollLeft = inputRef.scrollLeft;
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

  /** How many characters fit on a line of the editor, for the formatter. */
  const editorColumns = () => {
    const style = getComputedStyle(inputRef);
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return 80;
    context.font = style.font;
    const charWidth = context.measureText("M").width || 10;
    const width =
      inputRef.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    return Math.max(40, Math.min(120, Math.floor(width / charWidth)));
  };

  /**
   * Rewrites the query in the Cypher style: keywords in capitals, one
   * clause per line, long lines broken to fit the editor. Undo (Ctrl+Z)
   * brings the old text back; the caret stays on the same token.
   */
  const formatCode = async () => {
    const code = inputRef.value;
    if (!code.trim()) return;
    try {
      const { formatQuery } = await import("../../utils/editor/cypherFormat");
      // Typed on in the meantime: leave the new text alone.
      if (inputRef.value !== code) return;
      const { formattedQuery, newCursorPos } = formatQuery(code, {
        maxColumn: editorColumns(),
        cursorPosition: inputRef.selectionStart,
      });
      if (formattedQuery === code) return;
      autocomplete.clearSuggestions();
      suppressAutocomplete = true;
      replaceRange(0, code.length, formattedQuery);
      if (newCursorPos !== undefined) {
        inputRef.setSelectionRange(newCursorPos, newCursorPos);
      }
    } catch (err) {
      // Best effort: a query the formatter cannot read stays as it is.
      console.warn("Formatting failed:", err);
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

  const warnSetting = useSetting("warnBeforeChanges");
  const [risk, setRisk] = createSignal<{
    risk: QueryRisk;
    answer: (decision: RiskDecision) => void;
  } | null>(null);

  /**
   * Whether to go ahead: asks first if the query would delete or change a
   * lot. Each query text is asked about once.
   */
  const mayRun = async (text: string) => {
    if (
      !warnSetting.get() ||
      confirmed.has(text) ||
      sessionStorage.getItem(QUIET_KEY)
    )
      return true;
    const found = await assessQuery(text);
    if (!found || !isRisky(found)) return true;
    const decision = await new Promise<RiskDecision>((answer) =>
      setRisk({ risk: found, answer })
    );
    setRisk(null);
    if (decision.quiet) sessionStorage.setItem(QUIET_KEY, "1");
    if (decision.run) confirmed.add(text);
    return decision.run;
  };

  // Reads of `query()` right after `setQuery()` still see the old value in
  // Solid 2, so the text to run is passed in explicitly.
  const executeQuery = async (text = query()) => {
    const trimmed = text.trim();
    if (!trimmed || loading()) return;

    setLoading(true);
    setError(null);

    try {
      if (!(await mayRun(trimmed))) return;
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
    // Shift+Alt+F, as in VS Code. `code`, because Alt changes `key` on a Mac.
    if (e.shiftKey && e.altKey && e.code === "KeyF") {
      e.preventDefault();
      void formatCode();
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
        <div class="lint-layer" ref={lintRef} aria-hidden="true" />

        <textarea
          class="editor-input"
          ref={(el) => {
            inputRef = el;
            el.value = currentText;
            highlightRef.innerHTML = highlightCypher(currentText);
            updateLineNumbers(currentText);
            paintMarks();
          }}
          onInput={() => {
            currentText = inputRef.value;
            setQuery(currentText);
            syncHighlight();
          }}
          onKeyDown={handleKeyDown}
          // Caret moved without typing: the parameter hint may change.
          onKeyUp={(e) => {
            if (
              e.key.startsWith("Arrow") ||
              e.key === "Home" ||
              e.key === "End"
            )
              updateSignature();
          }}
          onClick={updateSignature}
          onBlur={() => setSignature(null)}
          onScroll={syncScroll}
          // Solid 2 drops `false` attributes, so the value must be a string.
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
        />
      </div>

      <Show when={signature()}>
        {(sig) => (
          <div class="editor-hint editor-signature">
            <code>
              <Show when={sig().active} fallback={sig().label}>
                {(range) => (
                  <>
                    {sig().label.slice(0, range()[0])}
                    <strong>{sig().label.slice(range()[0], range()[1])}</strong>
                    {sig().label.slice(range()[1])}
                  </>
                )}
              </Show>
            </code>
            <Show when={sig().parameterDoc ?? sig().doc}>
              {(doc) => <span class="editor-hint-doc">{doc()}</span>}
            </Show>
          </div>
        )}
      </Show>

      <Show when={!signature() && marks().length > 0}>
        <div class="editor-hint editor-problems">
          <For each={shownMarks().slice(0, 1)}>
            {(mark) => (
              <button
                type="button"
                class={`editor-problem ${mark.severity}`}
                title={`${markText(mark)}\n${t("cypher_editor.lint.goTo")}`}
                onClick={() => goToMark(mark)}
              >
                <span class="editor-problem-dot" />
                <span class="editor-problem-where">
                  {t("cypher_editor.lint.at", {
                    line: mark.line,
                    column: mark.column,
                  })}
                </span>
                <span class="editor-problem-text">{markText(mark)}</span>
              </button>
            )}
          </For>
          <Show when={marks().length > 1}>
            <span class="editor-problem-more">
              {t("cypher_editor.lint.more", { count: marks().length - 1 })}
            </span>
          </Show>
        </div>
      </Show>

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
        <button
          type="button"
          class="shrink-0 text-gray-400 hover:text-blue-500 disabled:opacity-40 disabled:hover:text-gray-400"
          title={t("cypher_editor.format")}
          disabled={!query().trim()}
          onClick={() => void formatCode()}
        >
          <WandSparkles class="w-5 h-5" />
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
      <Show when={risk()} keyed>
        {(asked) => (
          <Loading fallback={null}>
            <RiskDialog
              risk={asked.risk}
              database={
                currentDatabase() ??
                databases().find((d) => d.isDefault)?.name ??
                "neo4j"
              }
              databaseChoice={currentDatabase()}
              onDecide={asked.answer}
            />
          </Loading>
        )}
      </Show>
    </FloatingDialog>
  );
};

export default CypherEditor;
