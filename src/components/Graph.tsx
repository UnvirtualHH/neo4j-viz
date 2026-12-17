import { Application } from "pixi.js";
import { Viewport } from "pixi-viewport";
import {
  type Component,
  createEffect,
  createSignal,
  onSettled,
  Show,
} from "solid-js";
import { useAppContext } from "../AppContext";
import type Edge from "../graph/edge";
import type { GraphData } from "../graph/model";
import NetworkGraph, { type LayoutType } from "../graph/networkgraph";
import type Node from "../graph/node";
import { graphTheme, renderResolution } from "../graph/style";
import {
  getNeighbours,
  updateNodeProperties,
  updateRelationshipProperties,
} from "../service/cypher";
import { useSetting } from "../store/settings";
import { isDark } from "../store/theme";
import debounce from "../utils/debounce";
import ExportControl from "./graph/ExportControl";
import LayoutSwitcher from "./graph/LayoutSwitcher";
import Legend, { type LegendEntry } from "./graph/Legend";
import createMinimap, { type Minimap } from "./graph/minimap";
import PropertiesDialog from "./graph/PropertiesDialog";
import ZoomControl from "./graph/ZoomControl";
import Search from "./search/Search";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

type Inspected = {
  kind: "node" | "relationship";
  id: string;
  title: string;
  data: Record<string, unknown>;
};

const Graph: Component<{ data: GraphData }> = (props) => {
  const { t } = useAppContext();
  const [selectedLayout, setSelectedLayout] = createSignal<LayoutType>("force");
  const [ready, setReady] = createSignal(false);
  const [matchCount, setMatchCount] = createSignal(0);
  /** Which search match was jumped to last (null: none yet). */
  const [matchIndex, setMatchIndex] = createSignal<number | null>(null);
  const [zoomLevel, setZoomLevel] = createSignal(1);
  const [inspected, setInspected] = createSignal<Inspected | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [legend, setLegend] = createSignal<LegendEntry[]>([]);
  const refreshLegend = () => setLegend(graph.labelSummary());
  const zoomSetting = useSetting("requireCtrlForZoom");

  let canvasRef!: HTMLCanvasElement;
  const pixiApp = new Application();
  let pixiInitialized = false;
  let viewport: Viewport | undefined;
  let minimap: Minimap | undefined;
  let searchTerm = "";
  // Fit the view once after each new result has been laid out.
  let fitPending = false;

  if (import.meta.env.DEV) {
    // Handy in the browser console while developing.
    Object.assign(window, { __graph: () => ({ graph, viewport, pixiApp }) });
  }

  /** The user moved the view or a node: don't jump around any more. */
  const cancelAutoFit = () => {
    fitPending = false;
    viewport?.plugins.remove("animate");
  };

  const graph = new NetworkGraph({
    onDragStart: cancelAutoFit,
    onNodeClick: (node) => inspectNode(node),
    onNodeDoubleClick: (node) => expand(node),
    onEdgeClick: (edge) => inspectEdge(edge),
    onLayoutSettled: () => {
      if (fitPending) {
        fitPending = false;
        fitView(true);
      }
    },
  });

  const showNotice = debounce(() => setNotice(null), 2500);
  const flash = (text: string) => {
    setNotice(text);
    showNotice();
  };

  // ---------- view ----------

  function fitView(animate: boolean) {
    const box = graph.bounds();
    if (!viewport || !box) return;
    const margin = 80;
    const scale = Math.min(
      MAX_ZOOM,
      1.5,
      Math.max(
        MIN_ZOOM,
        Math.min(
          viewport.screenWidth / (box.width + margin * 2),
          viewport.screenHeight / (box.height + margin * 2)
        )
      )
    );
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (animate) {
      viewport.animate({
        time: 500,
        position: center,
        scale,
        ease: "easeInOutSine",
        removeOnInterrupt: true,
        callbackOnComplete: () => setZoomLevel(viewport?.scale.x ?? 1),
      });
    } else {
      viewport.setZoom(scale, true);
      viewport.moveCenter(center);
      setZoomLevel(scale);
    }
  }

  /** Zooms around a point on screen (default: the middle). */
  function setZoomTo(scale: number, screenPoint?: { x: number; y: number }) {
    if (!viewport) return;
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
    const point = screenPoint ?? {
      x: viewport.screenWidth / 2,
      y: viewport.screenHeight / 2,
    };
    const before = viewport.toWorld(point.x, point.y);
    viewport.scale.set(clamped);
    const after = viewport.toWorld(point.x, point.y);
    viewport.x += (after.x - before.x) * clamped;
    viewport.y += (after.y - before.y) * clamped;
    setZoomLevel(clamped);
    viewport.emit("zoomed", { viewport, type: "wheel" });
  }

  // ---------- interaction ----------

  function inspectNode(node: Node) {
    graph.select(node.id);
    setInspected({
      kind: "node",
      id: node.id,
      title: node.model.labels.join(", ") || "Node",
      data: node.model.properties,
    });
  }

  function inspectEdge(edge: Edge) {
    graph.select(edge.id);
    setInspected({
      kind: "relationship",
      id: edge.id,
      title: edge.model.type,
      data: edge.model.properties,
    });
  }

  async function expand(node: Node) {
    try {
      const neighbours = await getNeighbours(node.id);
      const added = graph.addData(neighbours, node.id);
      refreshLegend();
      if (searchTerm) {
        setMatchCount(graph.highlight(searchTerm));
        setMatchIndex(null);
      }
      flash(
        added.nodes || added.rels
          ? t("graph.expanded", { nodes: added.nodes, rels: added.rels })
          : t("graph.nothingToExpand")
      );
    } catch (err) {
      console.error(err);
      flash(t("graph.expandFailed"));
    }
  }

  async function saveProperties(
    item: Inspected,
    updates: Record<string, unknown>,
    toRemove: string[]
  ) {
    if (item.kind === "node") {
      await updateNodeProperties(item.id, updates, toRemove, item.data);
      const node = graph.getNode(item.id);
      if (node) graph.updateNodeModel({ ...node.model, properties: updates });
    } else {
      await updateRelationshipProperties(item.id, updates, toRemove, item.data);
      const edge = graph.getEdges().find((e) => e.id === item.id);
      if (edge) graph.updateEdgeModel({ ...edge.model, properties: updates });
    }
    setInspected({ ...item, data: updates });
    refreshLegend();
    flash(t("graph.saved"));
  }

  function removeItem(item: Inspected) {
    if (item.kind === "node") graph.removeNode(item.id);
    else graph.removeEdge(item.id);
    refreshLegend();
    minimap?.draw();
  }

  // ---------- Pixi lifecycle ----------

  const resize = debounce(() => {
    if (!pixiInitialized || !viewport) return;
    // Pixi writes the canvas size into its inline style, so the canvas's own
    // clientWidth/Height would never grow again: measure the window.
    const width = window.innerWidth;
    const height = window.innerHeight;
    pixiApp.renderer.resize(width, height);
    viewport.resize(width, height);
    minimap?.draw();
  }, 150);

  const initPixi = async (signal: AbortSignal) => {
    await pixiApp.init({
      canvas: canvasRef,
      background: graphTheme.background,
      width: canvasRef.clientWidth,
      height: canvasRef.clientHeight,
      antialias: true,
      autoDensity: true,
      resolution: renderResolution(),
    });
    pixiInitialized = true;
    if (signal.aborted) return;

    viewport = new Viewport({
      screenWidth: canvasRef.clientWidth,
      screenHeight: canvasRef.clientHeight,
      events: pixiApp.renderer.events,
      ticker: pixiApp.ticker,
    });
    viewport.drag().pinch().decelerate({ friction: 0.92 });
    viewport.on("drag-start", cancelAutoFit);
    viewport.on("pinch-start", cancelAutoFit);
    viewport.moveCenter(0, 0);
    viewport.addChild(graph);
    viewport.on("clicked", (e) => {
      // A click on empty space closes the selection.
      if (e.event.target === viewport) {
        graph.select(null);
        setInspected(null);
      }
    });
    pixiApp.stage.addChild(viewport);
    pixiApp.ticker.add((ticker) => graph.update(ticker.deltaMS));

    canvasRef.addEventListener(
      "wheel",
      (e) => {
        if (zoomSetting.get() && !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        cancelAutoFit();
        const factor = Math.exp(-e.deltaY * 0.0015);
        setZoomTo((viewport?.scale.x ?? 1) * factor, {
          x: e.offsetX,
          y: e.offsetY,
        });
      },
      { signal, passive: false }
    );
    window.addEventListener("resize", resize, { signal });

    minimap = createMinimap(pixiApp, viewport, graph);
    setReady(true);
  };

  onSettled(() => {
    const controller = new AbortController();
    initPixi(controller.signal);
    return () => {
      controller.abort();
      minimap?.destroy();
      graph.destroy({ children: true });
      // The viewport unregisters from the ticker, so it goes before the app.
      if (viewport) {
        pixiApp.stage.removeChild(viewport);
        viewport.destroy();
      }
      if (pixiInitialized) pixiApp.destroy(false, { children: true });
    };
  });

  // Dark mode: canvas background and edge colors follow the page theme.
  createEffect(
    () => ({ isReady: ready(), dark: isDark() }),
    ({ isReady, dark }) => {
      graph.setTheme(dark);
      if (isReady) pixiApp.renderer.background.color = graphTheme.background;
    }
  );

  // A new query result replaces the graph; the layout keeps running.
  createEffect(
    () => ({ isReady: ready(), data: props.data }),
    ({ isReady, data }) => {
      if (!isReady) return;
      setInspected(null);
      graph.setData(data);
      refreshLegend();
      if (searchTerm) {
        setMatchCount(graph.highlight(searchTerm));
        setMatchIndex(null);
      }
      viewport?.moveCenter(0, 0);
      fitPending = data.nodes.size > 0;
      minimap?.draw();
    }
  );

  createEffect(selectedLayout, (layout) => {
    if (graph.layout === layout) return;
    graph.setLayout(layout);
    fitPending = graph.size > 0;
  });

  const handleSearch = (term: string) => {
    searchTerm = term;
    setMatchCount(graph.highlight(term));
    setMatchIndex(null);
  };

  /** Enter in the search box: center the next (or previous) match. */
  const jumpToMatch = (step: 1 | -1) => {
    const count = matchCount();
    if (!count || !viewport) return;
    const current = matchIndex();
    const index =
      current === null
        ? step === 1
          ? 0
          : count - 1
        : (((current + step) % count) + count) % count;
    const target = graph.matchAt(index);
    if (!target) return;
    setMatchIndex(index);
    cancelAutoFit();
    graph.select(target.id);
    viewport.animate({
      time: 450,
      position: { x: target.x, y: target.y },
      scale: Math.max(viewport.scale.x, 1.2),
      ease: "easeInOutSine",
      removeOnInterrupt: true,
      callbackOnComplete: () => {
        setZoomLevel(viewport?.scale.x ?? 1);
        minimap?.draw();
      },
    });
  };

  return (
    <>
      <Search
        onSearch={handleSearch}
        onNext={() => jumpToMatch(1)}
        onPrevious={() => jumpToMatch(-1)}
        matchCount={matchCount()}
        matchIndex={matchIndex()}
      />
      <canvas class="w-dvw h-dvh" ref={canvasRef} />

      <Show when={notice()}>
        {(text) => (
          <div class="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-slate-800/90 px-3 py-1.5 text-xs text-white shadow">
            {text()}
          </div>
        )}
      </Show>

      <Show when={ready()}>
        <div class="absolute bottom-4 right-4 z-20 flex flex-col items-center">
          <ExportControl
            getPixiApp={() => pixiApp}
            getGraph={() => graph}
            getMinimap={() => minimap}
          />
          <ZoomControl
            zoomLevel={zoomLevel()}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            onZoomChange={(scale) => setZoomTo(scale)}
            onFit={() => fitView(true)}
          />
        </div>
      </Show>

      <Legend entries={legend()} onStyleChange={() => graph.restyle()} />

      <LayoutSwitcher
        selected={selectedLayout()}
        onSelectLayout={setSelectedLayout}
      />
      <Show when={inspected()} keyed>
        {(item) => (
          <PropertiesDialog
            data={item.data}
            title={item.title}
            type={item.kind}
            elementId={item.id}
            onClose={() => {
              graph.select(null);
              setInspected(null);
            }}
            onDeleted={() => removeItem(item)}
            onUpdateAll={(updates, toRemove) =>
              saveProperties(item, updates, toRemove).catch((err) => {
                console.error(err);
                flash(t("graph.saveFailed"));
              })
            }
          />
        )}
      </Show>
    </>
  );
};

export default Graph;
