import type { Application } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import type NetworkGraph from "../src/graph/networkgraph";

declare global {
  interface Window {
    /** Development handle (see src/components/Graph.tsx). */
    __graph: () => {
      graph: NetworkGraph;
      viewport: Viewport;
      pixiApp: Application;
    };
  }
}
