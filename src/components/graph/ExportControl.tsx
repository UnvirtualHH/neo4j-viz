import type { Component } from "solid-js";
import { useAppContext } from "../../AppContext";
import { exportGraphAsPNG, exportGraphAsSVG } from "../../utils/exportUtils";
import { FileImageIcon, ImageIcon } from "../icons";

type ExportControlProps = {
  getPixiApp?: () => any;
  getGraph?: () => any;
  getMinimap?: () => any;
};

const ExportControl: Component<ExportControlProps> = (props) => {
  const { t } = useAppContext();

  const handleExportPNG = () => {
    const app = props.getPixiApp?.();
    if (app?.renderer && app.stage) {
      // Off-screen parts are normally skipped; the image needs all of it.
      // The next frame culls again.
      props.getGraph?.()?.showAll?.();
      exportGraphAsPNG(
        app.renderer,
        app.stage,
        props.getMinimap?.()?.container
      );
    }
  };

  const handleExportSVG = () => {
    const graph = props.getGraph?.();
    if (graph) exportGraphAsSVG(graph, t("export.noNodes"));
  };

  return (
    <div class="glass p-3 rounded-xl shadow-lg flex flex-col items-center gap-2 mb-3">
      <button
        type="button"
        class="text-white text-2xl leading-none w-8 h-8 rounded-full flex items-center justify-center hover:scale-110 transition"
        title={t("export.png")}
        aria-label={t("export.png")}
        onClick={handleExportPNG}
      >
        <ImageIcon class="w-5 h-5" />
      </button>
      <button
        type="button"
        class="text-white text-2xl leading-none w-8 h-8 rounded-full flex items-center justify-center hover:scale-110 transition"
        title={t("export.svg")}
        aria-label={t("export.svg")}
        onClick={handleExportSVG}
      >
        <FileImageIcon class="w-5 h-5" />
      </button>
    </div>
  );
};

export default ExportControl;
