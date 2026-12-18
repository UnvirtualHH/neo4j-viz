import neo4j from "neo4j-driver";
import { type Component, createMemo, createSignal, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { toTableValue } from "../../service/cypher";
import { inferNeo4jType } from "../../types/neo4jvalues";
import { editableText, reparseLike } from "../../utils/propertyValue";
import { ClipboardCopy, Trash } from "../icons";
import { neo4jTypeColors, neo4jTypeIcons } from "../layout/Neo4jTypeIcons";

type EditablePropProps = {
  keyName: string;
  value: unknown;
  /** Differs from what is stored in the database. */
  changed?: boolean;
  onChange: (val: unknown) => void;
  onCopy: () => void;
  onDelete?: () => void;
};

/** The value as Cypher would write it: for copying and the tooltip. */
export function cypherValue(value: unknown): string {
  const plain = toTableValue(value);
  if (plain === null || plain === undefined) return "null";
  // Points and temporal values already read as Cypher.
  if (typeof plain === "string" && plain !== value) return plain;
  return JSON.stringify(plain);
}

/**
 * How a value reads in the list: text as is, a geographic point as
 * "latitude, longitude", a list of simple values comma-separated.
 */
export function displayValue(value: unknown): string {
  if (neo4j.isPoint(value)) {
    const srid = Number(value.srid);
    const coords =
      srid === 4326 || srid === 4979 ? [value.y, value.x] : [value.x, value.y];
    if (value.z !== undefined) coords.push(value.z);
    return coords.join(", ");
  }
  const plain = toTableValue(value);
  if (typeof plain === "string") return plain;
  if (plain === null || plain === undefined) return "null";
  if (
    Array.isArray(plain) &&
    plain.every((item) => typeof item !== "object" || item === null)
  ) {
    return plain.map(String).join(", ");
  }
  return JSON.stringify(plain);
}

/**
 * One property: type icon and key on the left, the value on the right,
 * wrapped rather than cut off. Text, numbers, dates, times, durations,
 * points and lists of simple values are edited in place (Enter keeps,
 * Escape reverts), with a date or time picker where the browser has one;
 * booleans with a checkbox. Anything else is shown only.
 *
 * Rows sit in the list's grid (subgrid), so all keys share one column
 * exactly as wide as the longest key.
 */
const EditableProp: Component<EditablePropProps> = (props) => {
  const { t } = useAppContext();
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);

  const value = createMemo(() => toTableValue(props.value));
  const kind = createMemo(() => typeof value());
  /** Date, time, duration, point or list: edited as text in a fixed form. */
  const structured = createMemo(() => editableText(props.value));
  const editable = () =>
    kind() === "string" || kind() === "number" || structured() !== null;
  const type = () => inferNeo4jType(props.value);

  /** The browser's own picker where it has one; plain text otherwise. */
  const inputType = () => {
    if (kind() === "number") return "number";
    // Pickers cannot show years before 1 or after 9999.
    if (!/^\d{4}-|^\d{2}:/.test(structured() ?? "")) return "text";
    switch (type()) {
      case "date":
        return "date";
      case "time":
      case "localTime":
        return "time";
      case "dateTime":
      case "localDateTime":
        return "datetime-local";
      default:
        return "text";
    }
  };
  /** Seconds always; milliseconds too if the value has them. */
  const step = () =>
    inputType() === "time" || inputType() === "datetime-local"
      ? (structured() ?? "").includes(".")
        ? "0.001"
        : "1"
      : undefined;

  const start = () => {
    if (!editable()) return;
    setDraft(structured() ?? String(value()));
    setInvalid(false);
    setEditing(true);
  };

  /** Enter or leaving the field. An invalid entry keeps the field open on
   * Enter and is dropped when the field is left. */
  const commit = (leaving: boolean) => {
    if (!editing()) return;
    const raw = draft();
    let next: unknown = raw;
    if (structured() !== null) {
      if (raw.trim() === structured()) {
        setEditing(false);
        return;
      }
      const parsed = reparseLike(props.value, raw);
      if (!parsed.ok) {
        if (leaving) setEditing(false);
        else setInvalid(true);
        return;
      }
      setEditing(false);
      props.onChange(parsed.value);
      return;
    }
    setEditing(false);
    if (kind() === "number") {
      const n = Number(raw.trim());
      if (raw.trim() === "" || Number.isNaN(n)) return;
      next = n;
    }
    if (next !== value()) props.onChange(next);
  };

  return (
    <li
      class={[
        "group col-span-3 grid grid-cols-subgrid items-start gap-x-3 pl-2 pr-1 py-1.5 border-l-2 border-b border-b-white/5 last:border-b-transparent hover:bg-white/[0.04]",
        props.changed ? "border-l-blue-400" : "border-l-transparent",
      ]}
    >
      <div
        class="flex items-center gap-1.5 min-w-0 max-w-[11rem] pt-0.5"
        title={`${props.keyName} (${type()})`}
      >
        <span
          class={`shrink-0 [&_svg]:w-3.5 [&_svg]:h-3.5 ${neo4jTypeColors[type()] ?? "text-slate-400"}`}
        >
          {neo4jTypeIcons[type()]?.() ?? neo4jTypeIcons.any()}
        </span>
        <span class="truncate text-[13px] text-slate-200">{props.keyName}</span>
      </div>

      <div class="min-w-0">
        <Show
          when={kind() === "boolean"}
          fallback={
            <Show
              when={editing()}
              fallback={
                <button
                  type="button"
                  class={[
                    "w-full text-left px-1.5 py-0.5 -my-px rounded border border-transparent whitespace-pre-wrap break-words tabular-nums",
                    editable()
                      ? "text-white hover:border-slate-500 hover:bg-black/20 cursor-text"
                      : "text-slate-200 cursor-default",
                  ]}
                  title={
                    editable()
                      ? t("properties_dialog.click_to_edit")
                      : cypherValue(props.value)
                  }
                  onClick={start}
                >
                  {displayValue(props.value)}
                </button>
              }
            >
              <input
                ref={(el) =>
                  queueMicrotask(() => {
                    el.focus();
                    el.select();
                  })
                }
                type={inputType()}
                step={step()}
                class={[
                  "w-full px-1.5 py-0.5 -my-px rounded border bg-black/30 text-white outline-none tabular-nums [color-scheme:dark]",
                  invalid() ? "border-red-400" : "border-blue-400",
                ]}
                title={
                  invalid() ? t("properties_dialog.invalid_value") : undefined
                }
                value={draft()}
                onInput={(e) => {
                  setDraft(e.currentTarget.value);
                  setInvalid(false);
                }}
                onBlur={() => commit(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit(false);
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditing(false);
                  }
                }}
              />
            </Show>
          }
        >
          <label class="inline-flex items-center gap-2 px-1.5 cursor-pointer">
            <input
              type="checkbox"
              class="w-4 h-4 accent-blue-500"
              checked={value() === true}
              onChange={(e) => props.onChange(e.currentTarget.checked)}
            />
            <span>
              {value() ? t("add_property.true") : t("properties_dialog.false")}
            </span>
          </label>
        </Show>
      </div>

      <div class="flex items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
        <button
          type="button"
          class="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
          title={t("properties_dialog.copy_property")}
          onClick={props.onCopy}
        >
          <ClipboardCopy size={14} stroke-width={2} />
        </button>
        <Show when={props.onDelete}>
          <button
            type="button"
            class="p-1 rounded text-slate-400 hover:text-red-300 hover:bg-red-500/20"
            title={t("properties_dialog.delete_property")}
            onClick={props.onDelete}
          >
            <Trash size={14} stroke-width={2} />
          </button>
        </Show>
      </div>
    </li>
  );
};

export default EditableProp;
