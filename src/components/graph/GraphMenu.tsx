import { type JSX, Portal } from "@solidjs/web";
import { type Component, For } from "solid-js";
import { onClickOutside } from "../../utils/clickOutside";

export type GraphMenuItem = {
  label: string;
  icon?: JSX.Element;
  danger?: boolean;
  onSelect: () => void;
};

type Props = {
  /** Where it opens, in window coordinates. */
  at: { x: number; y: number };
  title?: string;
  items: GraphMenuItem[];
  onClose: () => void;
};

const WIDTH = 220;

/**
 * The graph's context menu: opens at the mouse, stays inside the window,
 * closes on a click elsewhere, Escape or a choice.
 */
const GraphMenu: Component<Props> = (props) => {
  let ref: HTMLDivElement | undefined;
  onClickOutside(
    () => ref,
    () => props.onClose()
  );

  const left = () => Math.min(props.at.x, window.innerWidth - WIDTH - 8);
  // Roughly the menu's height: 34px per item, plus title and padding.
  const top = () =>
    Math.min(
      props.at.y,
      window.innerHeight - props.items.length * 34 - (props.title ? 30 : 0) - 16
    );

  return (
    <Portal>
      <div
        ref={(el) => {
          ref = el;
        }}
        role="menu"
        class="fixed rounded-md border border-slate-600 bg-slate-800 text-slate-100 shadow-xl text-sm py-1"
        style={{
          left: `${left()}px`,
          top: `${top()}px`,
          width: `${WIDTH}px`,
          "z-index": 3000,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {props.title && (
          <div class="px-3 pt-1.5 pb-1 text-[11px] uppercase tracking-wide font-semibold text-slate-400 truncate">
            {props.title}
          </div>
        )}
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              role="menuitem"
              class={[
                "w-full flex items-center gap-2.5 px-3 py-1.5 text-left",
                item.danger
                  ? "text-red-300 hover:bg-red-600 hover:text-white"
                  : "hover:bg-white/10",
              ]}
              onClick={() => {
                props.onClose();
                item.onSelect();
              }}
            >
              <span class="w-4 shrink-0 flex justify-center opacity-80">
                {item.icon}
              </span>
              {item.label}
            </button>
          )}
        </For>
      </div>
    </Portal>
  );
};

export default GraphMenu;
