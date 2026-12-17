import { createSignal, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { X } from "../icons";

type SearchProps = {
  onSearch: (query: string) => void;
  /** Enter / Shift+Enter: jump to the next / previous match. */
  onNext: () => void;
  onPrevious: () => void;
  matchCount: number;
  matchIndex: number | null;
};

export default function Search(props: SearchProps) {
  const { t } = useAppContext();
  const [query, setQuery] = createSignal("");
  let inputRef: HTMLInputElement | undefined;

  const update = (value: string) => {
    setQuery(value);
    props.onSearch(value);
  };

  const clear = () => {
    update("");
    inputRef?.focus();
  };

  return (
    <div class="fixed top-3 left-16 z-40">
      <div class="relative w-[280px]">
        <input
          ref={(el) => (inputRef = el)}
          type="text"
          value={query()}
          onInput={(e) => update(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") clear();
            if (e.key === "Enter" && query()) {
              e.preventDefault();
              if (e.shiftKey) props.onPrevious();
              else props.onNext();
            }
          }}
          placeholder={t("search.placeholder")}
          title={t("search.hint")}
          class="w-full p-2 pr-24 rounded border border-gray-400 shadow bg-white text-sm focus:outline-none"
        />
        <div class="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          <Show when={query()}>
            <span
              class="text-xs text-gray-500 tabular-nums"
              title={t("search.hint")}
            >
              {props.matchIndex === null
                ? t("search.matches", { count: props.matchCount })
                : t("search.position", {
                    index: props.matchIndex + 1,
                    count: props.matchCount,
                  })}
            </span>
            <button
              type="button"
              class="p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              title={t("search.clear")}
              aria-label={t("search.clear")}
              onClick={clear}
            >
              <X size={14} />
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
}
