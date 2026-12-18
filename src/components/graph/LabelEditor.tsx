import { type Component, createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { styleForLabel, textColorFor } from "../../graph/style";
import { splitLabels } from "../../service/cypher";
import { Plus, X } from "../icons";

type Props = {
  kind: "node" | "relationship";
  /** Labels (or the one type) as they would be saved now. */
  value: string[];
  /** As stored in the database, to mark what is new. */
  original: string[];
  suggestions: readonly string[];
  onChange: (value: string[]) => void;
};

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/**
 * The labels of a node as coloured chips: × removes one, "+" adds more.
 * For a relationship its type, which a click lets you change. Changes are
 * only kept here until the dialog saves them.
 */
const LabelEditor: Component<Props> = (props) => {
  const { t } = useAppContext();
  const [adding, setAdding] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const listId = `labels-${Math.random().toString(36).slice(2)}`;
  const isNode = () => props.kind === "node";

  const open = () => {
    // Empty, also for a type: the browser's suggestion list only offers
    // entries matching what is in the field. The current type is the
    // placeholder, and leaving the field empty keeps it.
    setDraft("");
    setAdding(true);
  };

  const apply = () => {
    const text = draft().trim();
    setAdding(false);
    if (!text) return;
    if (isNode()) {
      const added = splitLabels(text).filter((l) => !props.value.includes(l));
      if (added.length) props.onChange([...props.value, ...added]);
    } else if (text !== props.value[0]) {
      props.onChange([text]);
    }
  };

  const isNew = (label: string) => !props.original.includes(label);

  return (
    <div class="flex flex-wrap items-center gap-1 flex-1 min-w-0">
      <For each={adding() && !isNode() ? [] : props.value}>
        {(label) => (
          <span
            class={[
              "group/chip inline-flex items-center gap-0.5 py-0.5 text-xs font-medium border",
              isNode() ? "rounded-full pl-2 pr-1" : "rounded px-2",
              isNew(label)
                ? "border-blue-400 ring-1 ring-blue-400"
                : "border-black/10",
            ]}
            style={
              isNode()
                ? {
                    background: hex(styleForLabel(label).color),
                    color: hex(textColorFor(styleForLabel(label).color)),
                  }
                : { background: "#475569", color: "white" }
            }
          >
            <Show
              when={isNode()}
              fallback={
                <button
                  type="button"
                  class="hover:underline"
                  title={t("labels.changeType")}
                  onClick={open}
                >
                  :{label}
                </button>
              }
            >
              {label}
              <button
                type="button"
                class="ml-0.5 rounded-full p-0.5 opacity-60 hover:opacity-100 hover:bg-black/15"
                title={t("labels.remove", { label })}
                onClick={() =>
                  props.onChange(props.value.filter((l) => l !== label))
                }
              >
                <X size={11} stroke-width={2.5} />
              </button>
            </Show>
          </span>
        )}
      </For>

      <Show
        when={adding()}
        fallback={
          <Show when={isNode()}>
            <button
              type="button"
              class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs text-slate-300 border border-dashed border-slate-500 hover:text-white hover:border-slate-300"
              title={t("labels.add")}
              onClick={open}
            >
              <Plus size={11} stroke-width={2.5} />
              {props.value.length === 0 ? t("labels.add") : ""}
            </button>
          </Show>
        }
      >
        <input
          ref={(el) => queueMicrotask(() => el.select())}
          class="h-6 w-36 px-2 rounded border border-blue-400 bg-black/30 text-white text-xs outline-none placeholder:text-slate-400 font-mono"
          placeholder={
            isNode()
              ? t("labels.placeholder")
              : (props.value[0] ?? t("labels.typePlaceholder"))
          }
          list={listId}
          autocomplete="off"
          value={draft()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft("");
              setAdding(false);
            }
          }}
        />
        <datalist id={listId}>
          <For each={props.suggestions.filter((s) => !props.value.includes(s))}>
            {(item) => <option value={item} />}
          </For>
        </datalist>
      </Show>
    </div>
  );
};

export default LabelEditor;
