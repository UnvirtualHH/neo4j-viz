import { type Application, Container, Graphics } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import type NetworkGraph from "../../graph/networkgraph";
import type Node from "../../graph/node";
import { useSetting } from "../../store/settings";

export type Minimap = {
  container: Container;
  draw: () => void;
  destroy: () => void;
};

const SIZE = 200;
const PADDING = 10;

type Bounds = { minX: number; maxX: number; minY: number; maxY: number };

function graphBounds(graph: NetworkGraph): Bounds | null {
  const nodes = graph.getNodes();
  if (nodes.length === 0) return null;

  const bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  for (const node of nodes) {
    bounds.minX = Math.min(bounds.minX, node.position.x);
    bounds.maxX = Math.max(bounds.maxX, node.position.x);
    bounds.minY = Math.min(bounds.minY, node.position.y);
    bounds.maxY = Math.max(bounds.maxY, node.position.y);
  }

  // 10% breathing room around the outermost nodes.
  const padX = (bounds.maxX - bounds.minX || 1) * 0.1;
  const padY = (bounds.maxY - bounds.minY || 1) * 0.1;
  return {
    minX: bounds.minX - padX,
    maxX: bounds.maxX + padX,
    minY: bounds.minY - padY,
    maxY: bounds.maxY + padY,
  };
}

/**
 * Draws an overview of the graph in the bottom-left corner. The caller owns
 * the result and must call destroy() before creating the next one.
 */
export default function createMinimap(
  app: Application,
  viewport: Viewport,
  graph: NetworkGraph
): Minimap {
  const container = new Container();

  if (!useSetting("enableMinimap").get()) {
    return { container, draw: () => {}, destroy: () => container.destroy() };
  }

  const overlay = new Graphics();
  const viewFrame = new Graphics();

  let lastFrame: { x: number; y: number; w: number; h: number } | null = null;
  let fadeTimeout: ReturnType<typeof setTimeout> | null = null;
  let fadeProgress = 1.5;

  // Maps world coordinates to minimap coordinates, centered in the square.
  const projection = (b: Bounds) => {
    const width = b.maxX - b.minX || 1;
    const height = b.maxY - b.minY || 1;
    const scale = Math.min(SIZE / width, SIZE / height);
    const offsetX = (SIZE - width * scale) / 2;
    const offsetY = (SIZE - height * scale) / 2;
    return {
      scale,
      x: (wx: number) => (wx - b.minX) * scale + offsetX,
      y: (wy: number) => (wy - b.minY) * scale + offsetY,
      toWorldX: (mx: number) => (mx - offsetX) / scale + b.minX,
      toWorldY: (my: number) => (my - offsetY) / scale + b.minY,
    };
  };

  const fadeOut = () => {
    fadeProgress -= 0.05;
    if (fadeProgress <= 0) {
      fadeProgress = 1.5;
      viewFrame.alpha = 0;
      app.ticker.remove(fadeOut);
    } else {
      viewFrame.alpha = Math.min(fadeProgress, 1);
    }
  };

  /** What the overview was drawn from; only a change redraws it. */
  let drawn: { revision: number; height: number } | null = null;
  let p: ReturnType<typeof projection> | null = null;

  /** Redraws the overview if the graph changed, then the view frame. */
  const update = (force = false) => {
    if (container.destroyed) return;
    if (
      force ||
      !drawn ||
      drawn.revision !== graph.revision ||
      drawn.height !== app.screen.height
    ) {
      drawn = { revision: graph.revision, height: app.screen.height };
      drawGraph();
    }
    if (p) drawFrame(p);
  };
  const draw = () => update(true);
  const onViewChange = () => update();

  const drawGraph = () => {
    const bounds = graphBounds(graph);
    if (!bounds) {
      // Nothing left to show: no stale dots of an earlier graph.
      overlay.clear();
      viewFrame.clear();
      lastFrame = null;
      p = null;
      return;
    }
    p = projection(bounds);
    const proj = p;

    container.position.set(PADDING, app.screen.height - SIZE - PADDING);

    overlay.clear();
    overlay
      .roundRect(0, 0, SIZE, SIZE, 8)
      .fill({ color: 0x1e1e1e, alpha: 0.85 });

    for (const edge of graph.getEdges()) {
      overlay
        .moveTo(
          proj.x(edge.startNode.position.x),
          proj.y(edge.startNode.position.y)
        )
        .lineTo(
          proj.x(edge.endNode.position.x),
          proj.y(edge.endNode.position.y)
        );
    }
    overlay.stroke({ width: 1, color: 0x888888, alpha: 0.4 });

    // One fill per colour: a fill call per dot is slow with thousands.
    const byColor = new Map<number, Node[]>();
    for (const node of graph.getNodes()) {
      const color = node.color ?? 0x3fa9f5;
      const list = byColor.get(color);
      if (list) list.push(node);
      else byColor.set(color, [node]);
    }
    for (const [color, nodes] of byColor) {
      for (const node of nodes) {
        overlay.circle(proj.x(node.position.x), proj.y(node.position.y), 2);
      }
      overlay.fill(color);
    }
  };

  const drawFrame = (p: ReturnType<typeof projection>) => {
    const view = viewport.getVisibleBounds();
    const vx = Math.max(0, Math.min(p.x(view.x), SIZE));
    const vy = Math.max(0, Math.min(p.y(view.y), SIZE));
    const vw = Math.min(view.width * p.scale, SIZE - vx);
    const vh = Math.min(view.height * p.scale, SIZE - vy);

    const changed =
      !lastFrame ||
      lastFrame.x !== vx ||
      lastFrame.y !== vy ||
      lastFrame.w !== vw ||
      lastFrame.h !== vh;
    if (!changed) return;

    lastFrame = { x: vx, y: vy, w: vw, h: vh };
    app.ticker.remove(fadeOut);
    fadeProgress = 1.5;
    viewFrame.alpha = 1;
    viewFrame
      .clear()
      .rect(vx, vy, vw, vh)
      .fill({ color: 0xffff00, alpha: 0.1 })
      .stroke({ width: 2, color: 0xffff00, alpha: 0.9 });

    if (fadeTimeout) clearTimeout(fadeTimeout);
    fadeTimeout = setTimeout(() => app.ticker.add(fadeOut), 1000);
  };

  overlay.eventMode = "static";
  overlay.cursor = "pointer";
  overlay.on("pointerdown", (event) => {
    const bounds = graphBounds(graph);
    if (!bounds) return;
    const p = projection(bounds);
    const local = event.getLocalPosition(overlay);
    viewport.moveCenter(p.toWorldX(local.x), p.toWorldY(local.y));
    draw();
  });

  container.addChild(overlay, viewFrame);
  app.stage.addChild(container);

  // Checked every frame, but drawn only when something changed.
  viewport.on("frame-end", onViewChange);

  const destroy = () => {
    if (fadeTimeout) clearTimeout(fadeTimeout);
    app.ticker.remove(fadeOut);
    viewport.off("frame-end", onViewChange);
    container.destroy({ children: true });
  };

  return { container, draw, destroy };
}
