import { Portal } from "@solidjs/web";
import { type Component, createSignal, For, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { onClickOutside, POPUP_TOGGLE_ATTR } from "../../utils/clickOutside";
import {
  parsePropertyValue,
  type SelectableType,
  VALUE_EXAMPLES,
} from "../../utils/propertyValue";
import { Check, X } from "../icons";
import { neo4jTypeColors, neo4jTypeIcons } from "../layout/Neo4jTypeIcons";

type GroupKey = "simple" | "temporal" | "structured";
// Labels are looked up at render time (add_property.groups.* and
// add_property.types.*) so they follow the language switch.
const groupedTypes: {
  group: GroupKey;
  types: SelectableType[];
}[] = [
  {
    group: "simple",
    types: ["string", "boolean", "integer", "float"],
  },
  {
    group: "temporal",
    types: [
      "date",
      "time",
      "localTime",
      "dateTime",
      "localDateTime",
      "duration",
    ],
  },
  {
    group: "structured",
    types: ["point", "list"],
  },
];

/**
 * Room for all 13 types and their 3 group headings without scrolling
 * (measured: 450 px of content, plus a 1 px border above and below). With
 * less space than that it scrolls.
 */
const MENU_HEIGHT = 452;
const MENU_WIDTH = 200;

type Props = {
  existingKeys: string[];
  onAdd: (key: string, value: unknown) => void;
  onCancel: () => void;
};

/** Field look shared by the inputs and the type button (the dialog is always dark). */
const FIELD =
  "h-8 rounded border border-slate-500 bg-black/25 text-white placeholder:text-slate-400 outline-none focus:border-blue-400 [color-scheme:dark]";

const AddPropertyForm: Component<Props> = (props) => {
  const { t } = useAppContext();
  const [key, setKey] = createSignal("");
  const [value, setValue] = createSignal("");
  const [type, setType] = createSignal<SelectableType>("string");
  const [showDropdown, setShowDropdown] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  // Where the type menu opens, in window coordinates (see openMenu).
  const [menuPlace, setMenuPlace] = createSignal({
    left: 0,
    top: 0,
    bottom: 0,
    maxHeight: 0,
    up: false,
  });
  let typeButton: HTMLButtonElement | undefined;
  let menuRef: HTMLDivElement | undefined;

  /**
   * The menu floats above the page instead of sitting in the dialog, so
   * it is neither cut off nor makes the dialog scroll. It opens below the
   * button, or above when there is more room there.
   */
  const openMenu = () => {
    if (!typeButton) return;
    const rect = typeButton.getBoundingClientRect();
    const margin = 8;
    const below = window.innerHeight - rect.bottom - margin;
    const above = rect.top - margin;
    const up = below < MENU_HEIGHT && above > below;
    setMenuPlace({
      left: Math.min(rect.left, window.innerWidth - MENU_WIDTH - margin),
      top: rect.bottom + 4,
      bottom: window.innerHeight - rect.top + 4,
      maxHeight: Math.min(MENU_HEIGHT, (up ? above : below) - 4),
      up,
    });
    setShowDropdown(true);
  };

  onClickOutside(
    () => menuRef,
    () => setShowDropdown(false)
  );

  // A fixed menu would stay put while the dialog scrolls or moves: close it.
  onSettled(() => {
    const onScroll = (event: Event) => {
      if (menuRef?.contains(event.target as Node)) return;
      setShowDropdown(false);
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  });

  const handleAdd = () => {
    const k = key().trim();
    if (!k) {
      setError(t("add_property.keyMissing"));
      return;
    }
    if (props.existingKeys.includes(k)) {
      setError(t("add_property.keyExists"));
      return;
    }
    const parsed = parsePropertyValue(type(), value());
    if (!parsed.ok) {
      setError(
        t("add_property.invalid", {
          type: t(`add_property.types.${type()}`),
        })
      );
      return;
    }
    props.onAdd(k, parsed.value);
    setKey("");
    setValue("");
    setType("string");
    setError(null);
  };

  // Enter adds, Escape closes the form (unless it only closes the menu).
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAdd();
    } else if (e.key === "Escape" && !showDropdown()) {
      e.stopPropagation();
      props.onCancel();
    }
  };

  const inputType = () => {
    switch (type()) {
      case "date":
        return "date";
      case "time":
      case "localTime":
        return "time";
      case "dateTime":
      case "localDateTime":
        return "datetime-local";
      case "integer":
      case "float":
        return "number";
      default:
        return "text";
    }
  };

  return (
    <div class="rounded-md border border-dashed border-slate-500 bg-black/10 p-2 space-y-1">
      <div class="flex items-center gap-1.5">
        <input
          ref={(el) => queueMicrotask(() => el.focus())}
          class={`${FIELD} px-2 w-[34%] min-w-0 font-mono text-[13px]`}
          placeholder={t("add_property.key")}
          value={key()}
          onInput={(e) => {
            setKey(e.currentTarget.value);
            setError(null);
          }}
          onKeyDown={onKeyDown}
        />

        <button
          type="button"
          ref={(el) => {
            typeButton = el;
          }}
          {...{ [POPUP_TOGGLE_ATTR]: "" }}
          class={`${FIELD} w-8 shrink-0 flex items-center justify-center hover:border-slate-300`}
          title={`${t("add_property.chooseType")}: ${t(`add_property.types.${type()}`)}`}
          aria-haspopup="listbox"
          aria-expanded={showDropdown() ? "true" : "false"}
          onClick={() => (showDropdown() ? setShowDropdown(false) : openMenu())}
        >
          <span class={neo4jTypeColors[type()]}>
            {neo4jTypeIcons[type()]()}
          </span>
        </button>

        <Show
          when={type() === "boolean"}
          fallback={
            <input
              type={inputType()}
              step={type() === "float" ? "any" : undefined}
              class={`${FIELD} px-2 flex-1 min-w-0 text-[13px]`}
              placeholder={VALUE_EXAMPLES[type()] ?? t("add_property.value")}
              value={value()}
              onInput={(e) => {
                setValue(e.currentTarget.value);
                setError(null);
              }}
              onKeyDown={onKeyDown}
            />
          }
        >
          <label class="flex-1 flex items-center gap-2 px-2 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              class="w-4 h-4 accent-blue-500"
              checked={value() === "true"}
              onChange={(e) =>
                setValue(e.currentTarget.checked ? "true" : "false")
              }
              onKeyDown={onKeyDown}
            />
            {t("add_property.true")}
          </label>
        </Show>

        <button
          type="button"
          class="h-8 w-8 shrink-0 flex items-center justify-center rounded bg-blue-500 text-white hover:bg-blue-600"
          onClick={handleAdd}
          title={t("add_property.add")}
        >
          <Check size={16} />
        </button>
        <button
          type="button"
          class="h-8 w-8 shrink-0 flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/10"
          onClick={() => props.onCancel()}
          title={t("dialog.cancel")}
        >
          <X size={16} />
        </button>
      </div>

      <Show when={error()}>
        <p class="text-xs text-red-300 px-1">{error()}</p>
      </Show>

      <Show when={showDropdown()}>
        <Portal>
          <div
            ref={(el) => {
              menuRef = el;
            }}
            role="listbox"
            class="fixed rounded-md border border-slate-600 bg-slate-800 text-slate-100 shadow-xl text-sm overflow-y-auto py-1"
            style={{
              left: `${menuPlace().left}px`,
              ...(menuPlace().up
                ? { bottom: `${menuPlace().bottom}px` }
                : { top: `${menuPlace().top}px` }),
              width: `${MENU_WIDTH}px`,
              "max-height": `${menuPlace().maxHeight}px`,
              // Above the floating dialogs (2000).
              "z-index": 3000,
            }}
          >
            <For each={groupedTypes}>
              {(group) => (
                <>
                  <div class="px-2 pt-2 pb-0.5 text-[11px] uppercase tracking-wide font-semibold text-slate-400">
                    {t(`add_property.groups.${group.group}`)}
                  </div>
                  <For each={group.types}>
                    {(option) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={type() === option ? "true" : "false"}
                        class={[
                          "w-full flex items-center gap-2 px-2 py-1 text-left hover:bg-white/10",
                          type() === option ? "text-blue-300" : "",
                        ]}
                        onClick={() => {
                          if (option !== type()) setValue("");
                          setType(option);
                          setError(null);
                          setShowDropdown(false);
                        }}
                      >
                        <span class={neo4jTypeColors[option]}>
                          {neo4jTypeIcons[option]()}
                        </span>
                        <span>{t(`add_property.types.${option}`)}</span>
                      </button>
                    )}
                  </For>
                </>
              )}
            </For>
          </div>
        </Portal>
      </Show>
    </div>
  );
};

export default AddPropertyForm;
