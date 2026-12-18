import type { Component } from "solid-js";
import { useAppContext } from "../../AppContext";
import { Focus, ZoomIn, ZoomOut } from "../icons";

type ZoomControlProps = {
  zoomLevel: number;
  minZoom: number;
  maxZoom: number;
  onZoomChange: (zoom: number) => void;
  onFit?: () => void;
};

const ZoomControl: Component<ZoomControlProps> = (props) => {
  const { t } = useAppContext();
  const handleClick = (e: MouseEvent) => {
    const target = e.currentTarget as HTMLDivElement;
    const rect = target.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    const ratio = 1 - clickY / rect.height;
    const newZoom = props.minZoom + ratio * (props.maxZoom - props.minZoom);
    props.onZoomChange(parseFloat(newZoom.toFixed(2)));
  };

  /** Arrow keys zoom in steps, Home/End jump to the limits. */
  const handleKey = (e: KeyboardEvent) => {
    const clamp = (z: number) =>
      Math.min(props.maxZoom, Math.max(props.minZoom, z));
    const next =
      e.key === "ArrowUp" || e.key === "ArrowRight"
        ? props.zoomLevel * 1.2
        : e.key === "ArrowDown" || e.key === "ArrowLeft"
          ? props.zoomLevel / 1.2
          : e.key === "Home"
            ? props.minZoom
            : e.key === "End"
              ? props.maxZoom
              : null;
    if (next === null) return;
    e.preventDefault();
    props.onZoomChange(clamp(next));
  };

  return (
    <div class="glass p-3 rounded-xl shadow-lg flex flex-col items-center gap-2">
      <button
        type="button"
        class="text-white text-2xl leading-none w-8 h-8 rounded-full flex items-center justify-center hover:scale-110 transition"
        onClick={() =>
          props.onZoomChange(Math.min(props.zoomLevel * 1.2, props.maxZoom))
        }
        aria-label={t("zoom.in")}
      >
        <ZoomIn class="text-white w-5 h-5" />
      </button>

      <div
        role="slider"
        tabindex={0}
        aria-label={t("zoom.level")}
        aria-orientation="vertical"
        aria-valuemin={props.minZoom}
        aria-valuemax={props.maxZoom}
        aria-valuenow={Number(props.zoomLevel.toFixed(2))}
        class="relative h-32 w-3 bg-slate-600 rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400"
        onClick={handleClick}
        onKeyDown={handleKey}
      >
        <div
          class="absolute left-1/2 w-4 h-4 bg-blue-500 rounded-full shadow-md border border-white transition-transform"
          style={{
            bottom: `${((props.zoomLevel - props.minZoom) / (props.maxZoom - props.minZoom)) * 100}%`,
            transform: "translate(-50%, 50%)",
          }}
        />
      </div>

      <button
        type="button"
        class="text-white text-2xl leading-none w-8 h-8 rounded-full flex items-center justify-center hover:scale-110 transition"
        onClick={() =>
          props.onZoomChange(Math.max(props.zoomLevel / 1.2, props.minZoom))
        }
        aria-label={t("zoom.out")}
      >
        <ZoomOut class="text-white w-5 h-5" />
      </button>

      <button
        type="button"
        class="text-white text-2xl leading-none w-8 h-8 rounded-full flex items-center justify-center hover:scale-110 transition"
        onClick={() => props.onFit?.()}
        title={t("zoom.fit")}
        aria-label={t("zoom.fit")}
      >
        <Focus class="text-white w-5 h-5" />
      </button>
    </div>
  );
};

export default ZoomControl;
