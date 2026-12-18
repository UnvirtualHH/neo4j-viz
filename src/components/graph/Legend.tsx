import { createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import {
  CAPTION_LABEL,
  type NodeSize,
  PALETTE,
  styleForLabel,
  textColorFor,
  updateLabelStyle,
} from "../../graph/style";
import { onClickOutside } from "../../utils/clickOutside";

export type LegendEntry = {
  label: string;
  count: number;
  /** Nodes where this is the first label, the one that sets their look. */
  primary: number;
  keys: string[];
};

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const SIZES: NodeSize[] = ["s", "m", "l"];

/**
 * Labels in the current graph as colored chips. A click opens a small editor
 * for color, size and caption of that label (like in Neo4j Browser).
 * Labels that only ever come second are listed too, dashed and without
 * an editor: a node's look follows its first label.
 */
export default function Legend(props: {
  entries: LegendEntry[];
  onStyleChange: () => void;
}) {
  const { t } = useAppContext();
  const [open, setOpen] = createSignal<string | null>(null);
  // Styles live outside Solid; bumping this re-reads them after a change.
  const [version, setVersion] = createSignal(0);
  let rootRef: HTMLDivElement | undefined;

  const style = (label: string) => {
    version();
    return styleForLabel(label);
  };

  const change = (
    label: string,
    patch: Parameters<typeof updateLabelStyle>[1]
  ) => {
    updateLabelStyle(label, patch);
    setVersion((v) => v + 1);
    props.onStyleChange();
  };

  onClickOutside(
    () => rootRef,
    () => setOpen(null)
  );

  return (
    <div
      ref={(el) => (rootRef = el)}
      class="relative flex flex-wrap gap-1 max-w-[min(60vw,640px)]"
    >
      <For each={props.entries}>
        {(entry) => (
          <div class="relative">
            <Show when={entry.primary === 0}>
              <span
                class="inline-block px-2 py-0.5 rounded-full text-xs font-medium border border-dashed border-slate-400 text-slate-600 dark:text-slate-300"
                title={t("legend.secondary", { label: entry.label })}
              >
                {entry.label} ({entry.count})
              </span>
            </Show>
            <Show when={entry.primary > 0}>
              <button
                type="button"
                class="px-2 py-0.5 rounded-full text-xs font-medium shadow-sm border border-black/10 hover:brightness-110"
                style={{
                  background: hex(style(entry.label).color),
                  color: hex(textColorFor(style(entry.label).color)),
                }}
                title={t("legend.edit", { label: entry.label })}
                onClick={() =>
                  setOpen((current) =>
                    current === entry.label ? null : entry.label
                  )
                }
              >
                {entry.label} ({entry.count})
              </button>
            </Show>

            <Show when={open() === entry.label}>
              <div class="absolute left-0 top-full mt-1 w-64 rounded-lg bg-white shadow-xl border border-gray-200 p-3 text-xs text-gray-700 space-y-3 dark:bg-slate-800 dark:text-gray-100 dark:border-slate-600">
                <div>
                  <div class="font-semibold mb-1">{t("legend.color")}</div>
                  <div class="flex flex-wrap gap-1 items-center">
                    <For each={PALETTE}>
                      {(color) => (
                        <button
                          type="button"
                          class={[
                            "w-5 h-5 rounded-full border",
                            style(entry.label).color === color
                              ? "ring-2 ring-offset-1 ring-blue-500 border-white"
                              : "border-black/10",
                          ]}
                          style={{ background: hex(color) }}
                          aria-label={hex(color)}
                          onClick={() => change(entry.label, { color })}
                        />
                      )}
                    </For>
                    <input
                      type="color"
                      class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer"
                      title={t("legend.customColor")}
                      value={hex(style(entry.label).color)}
                      onInput={(e) =>
                        change(entry.label, {
                          color: Number.parseInt(
                            e.currentTarget.value.slice(1),
                            16
                          ),
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <div class="font-semibold mb-1">{t("legend.size")}</div>
                  <div class="flex gap-1">
                    <For each={SIZES}>
                      {(size) => (
                        <button
                          type="button"
                          class={[
                            "px-2 py-0.5 rounded border",
                            style(entry.label).size === size
                              ? "bg-blue-600 text-white border-blue-600"
                              : "border-gray-300 hover:bg-gray-100 dark:border-slate-500 dark:hover:bg-slate-700",
                          ]}
                          onClick={() => change(entry.label, { size })}
                        >
                          {t(`legend.sizes.${size}`)}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <label class="block">
                  <div class="font-semibold mb-1">{t("legend.caption")}</div>
                  <select
                    class="w-full px-2 py-1 rounded border border-gray-300 bg-white text-gray-800"
                    value={style(entry.label).caption ?? ""}
                    onChange={(e) =>
                      change(entry.label, {
                        caption: e.currentTarget.value || null,
                      })
                    }
                  >
                    <option value="">{t("legend.captionAuto")}</option>
                    <option value={CAPTION_LABEL}>
                      {t("legend.captionLabel")}
                    </option>
                    <For each={entry.keys}>
                      {(key) => <option value={key}>{key}</option>}
                    </For>
                  </select>
                </label>
              </div>
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}
