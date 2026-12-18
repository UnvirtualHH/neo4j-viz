import { For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { ChevronLeft, ChevronRight } from "../icons";

export type Crumb = { label: string };

/**
 * The path of drill-down views ("Result › Keanu Reeves › The Matrix").
 * Clicking an earlier entry returns to that view.
 */
export default function Breadcrumbs(props: {
  crumbs: Crumb[];
  onSelect: (index: number) => void;
}) {
  const { t } = useAppContext();
  const last = () => props.crumbs.length - 1;

  return (
    <Show when={props.crumbs.length > 1}>
      <nav
        aria-label={t("graph.trail.label")}
        class="glass flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-white max-w-[min(70vw,720px)] overflow-x-auto"
      >
        <button
          type="button"
          class="p-1 rounded hover:bg-white/10"
          title={t("graph.trail.back")}
          aria-label={t("graph.trail.back")}
          onClick={() => props.onSelect(last() - 1)}
        >
          <ChevronLeft size={14} />
        </button>
        <For each={props.crumbs}>
          {(crumb, index) => (
            <>
              <Show when={index() > 0}>
                <ChevronRight size={12} class="shrink-0 opacity-50" />
              </Show>
              <button
                type="button"
                disabled={index() === last()}
                aria-current={index() === last() ? "page" : undefined}
                onClick={() => props.onSelect(index())}
                class={[
                  "px-1.5 py-0.5 rounded whitespace-nowrap max-w-48 truncate",
                  index() === last()
                    ? "font-semibold cursor-default"
                    : "opacity-75 hover:opacity-100 hover:bg-white/10",
                ]}
              >
                {/* The first level is the query result: translated live. */}
                {index() === 0 ? t("graph.trail.root") : crumb.label}
              </button>
            </>
          )}
        </For>
      </nav>
    </Show>
  );
}
