import type { Component } from "solid-js";
import { useAppContext } from "../../AppContext";
import { Orbit, TreeDeciduous, Zap } from "../icons";

export type LayoutType = "force" | "radial" | "tree";

type LayoutSwitcherProps = {
  onSelectLayout: (layout: LayoutType) => void;
  selected: LayoutType;
};

const LayoutSwitcher: Component<LayoutSwitcherProps> = (props) => {
  const { t } = useAppContext();
  const layouts: { id: LayoutType; icon: typeof Zap }[] = [
    { id: "force", icon: Zap },
    { id: "radial", icon: Orbit },
    { id: "tree", icon: TreeDeciduous },
  ];

  return (
    <div class="absolute top-3 left-3 z-50 flex flex-col bg-white/90 rounded-md shadow p-1 gap-1">
      {layouts.map(({ id, icon: Icon }) => (
        <button
          type="button"
          class={`w-8 h-8 flex items-center justify-center rounded ${
            props.selected === id
              ? "bg-blue-500 text-white"
              : "bg-gray-100 hover:bg-gray-200 text-gray-700"
          }`}
          title={t(`layout.${id}`)}
          onClick={() => props.onSelectLayout(id)}
        >
          <Icon size={18} stroke-width={1.5} />
        </button>
      ))}
    </div>
  );
};

export default LayoutSwitcher;
