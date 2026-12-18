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
import { captionFor, graphTheme, renderResolution } from "../graph/style";
import {
  getNeighbours,
  updateNodeProperties,
  updateRelationshipProperties,
} from "../service/cypher";
import { useSetting } from "../store/settings";
import { isDark } from "../store/theme";
import debounce from "../utils/debounce";
import Breadcrumbs from "./graph/Breadcrumbs";
import ExportControl from "./graph/ExportControl";
import LayoutSwitcher from "./graph/LayoutSwitcher";
import Legend, { type LegendEntry } from "./graph/Legend";
import createMinimap, { type Minimap } from "./graph/minimap";
import PropertiesDialog from "./graph/PropertiesDialog";
import ZoomControl from "./graph/ZoomControl";
import Search from "./search/Search";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

type TrailLevel = {
  label: string;
  data: GraphData;
  centerId?: string;
  positions?: Map<string, { x: number; y: number }>;
  view?: { x: number; y: number; scale: number };
};

/** Most relationships loaded for one drill-down view. */
const DRILL_LIMIT = 150;

type Inspected = {
  kind: "node" | "relationship";
  id: string;
  title: string;
  /** Node labels, or the relationship type. */
  labels: string[];
  /** For a relationship: captions of its start and end node. */
  endpoints?: [string, string];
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
  /**
   * Drill-down path. Level 0 is the query result; each double-click adds
   * the neighbourhood of one node. Leaving a level stores its picture
   * (node positions and viewport) so going back shows it unchanged.
   */
  const [trail, setTrail] = createSignal<TrailLevel[]>([]);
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
    onNodeDoubleClick: (node, { shift }) =>
      shift ? expand(node) : drillInto(node),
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

  /** Zoom and centre that show the whole graph, or null without nodes. */
  function fitTarget() {
    const box = graph.bounds();
    if (!viewport || !box) return null;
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
    return { scale, center };
  }

  function fitView(animate: boolean) {
    const target = fitTarget();
    if (!viewport || !target) return;
    const { scale, center } = target;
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

  /**
   * While a new result is still being laid out, the view glides along with
   * it, so a big graph is seen whole while it unfolds instead of as a
   * zoomed-in corner. Ends with the animated fit once the layout settles,
   * or as soon as the user moves the view.
   */
  function followLayout() {
    const target = fitPending ? fitTarget() : null;
    if (!viewport || !target) return;
    const k = 0.12;
    const zoom = viewport.scale.x + (target.scale - viewport.scale.x) * k;
    const at = viewport.center;
    viewport.setZoom(zoom, true);
    viewport.moveCenter(
      at.x + (target.center.x - at.x) * k,
      at.y + (target.center.y - at.y) * k
    );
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
      labels: node.model.labels,
      data: node.model.properties,
    });
  }

  function inspectEdge(edge: Edge) {
    graph.select(edge.id);
    setInspected({
      kind: "relationship",
      id: edge.id,
      title: edge.model.type,
      labels: [edge.model.type],
      endpoints: [edge.model.startId, edge.model.endId].map((id) => {
        const end = graph.getNode(id);
        return end ? captionFor(end.model) : "?";
      }) as [string, string],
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

  /** Shows one level of the drill-down path. */
  function showLevel(level: TrailLevel) {
    setInspected(null);
    graph.setData(level.data, {
      centerId: level.centerId,
      positions: level.positions,
    });
    refreshLegend();
    if (searchTerm) {
      setMatchCount(graph.highlight(searchTerm));
      setMatchIndex(null);
    }
    if (level.view && viewport) {
      fitPending = false;
      viewport.setZoom(level.view.scale, true);
      viewport.moveCenter(level.view.x, level.view.y);
      setZoomLevel(level.view.scale);
    } else {
      viewport?.moveCenter(0, 0);
      fitPending = level.data.nodes.size > 0;
    }
    minimap?.draw();
  }

  /** Remembers how the current level looks before leaving it. */
  function snapshotCurrentLevel() {
    const levels = trail();
    const current = levels[levels.length - 1];
    if (!current || !viewport) return;
    current.positions = graph.positions();
    current.view = {
      x: viewport.center.x,
      y: viewport.center.y,
      scale: viewport.scale.x,
    };
  }

  /** Set while a drill-down is loading, so repeated clicks add nothing. */
  let drilling = false;

  /** Double-click: a new view with just this node and its neighbours. */
  async function drillInto(node: Node) {
    const levels = trail();
    // Already looking at this node, or still loading the previous click.
    if (drilling || levels[levels.length - 1]?.centerId === node.id) return;
    // A node visited before: return to its level instead of looping.
    const visited = levels.findIndex((level) => level.centerId === node.id);
    if (visited !== -1) {
      goToLevel(visited);
      return;
    }
    drilling = true;
    try {
      const data = await getNeighbours(node.id, DRILL_LIMIT);
      if (!data.nodes.has(node.id)) data.nodes.set(node.id, node.model);
      snapshotCurrentLevel();
      const level: TrailLevel = { label: node.label, data, centerId: node.id };
      setTrail([...trail(), level]);
      showLevel(level);
      if (data.rels.size >= DRILL_LIMIT) {
        flash(t("graph.limited", { count: DRILL_LIMIT }));
      }
    } catch (err) {
      console.error(err);
      flash(t("graph.expandFailed"));
    } finally {
      drilling = false;
    }
  }

  /** Back to an earlier level (breadcrumb click, Backspace, mouse back). */
  function goToLevel(index: number) {
    const levels = trail();
    if (index < 0 || index >= levels.length - 1) return;
    const kept = levels.slice(0, index + 1);
    setTrail(kept);
    showLevel(kept[index]);
  }

  const goBack = () => goToLevel(trail().length - 2);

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
    const view = viewport;
    pixiApp.ticker.add((ticker) => {
      followLayout();
      graph.update(ticker.deltaMS, view.getVisibleBounds());
    });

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

    // Back in the drill-down path: Backspace or Alt+Left (not while typing),
    // and the mouse's back button.
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    window.addEventListener(
      "keydown",
      (event) => {
        if (trail().length < 2 || isTyping(event.target)) return;
        const back =
          (event.key === "Backspace" && !event.altKey) ||
          (event.key === "ArrowLeft" && event.altKey);
        if (!back) return;
        event.preventDefault();
        goBack();
      },
      { signal }
    );
    window.addEventListener(
      "mouseup",
      (event) => {
        if (event.button !== 3 || trail().length < 2) return;
        event.preventDefault(); // keeps the browser from leaving the page
        goBack();
      },
      { signal }
    );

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
      const root: TrailLevel = { label: t("graph.trail.root"), data };
      setTrail([root]);
      showLevel(root);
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

      <div class="fixed top-14 left-16 z-30 flex flex-col items-start gap-2">
        <Breadcrumbs crumbs={trail()} onSelect={goToLevel} />
        <Legend entries={legend()} onStyleChange={() => graph.restyle()} />
      </div>

      <LayoutSwitcher
        selected={selectedLayout()}
        onSelectLayout={setSelectedLayout}
      />
      <Show when={inspected()} keyed>
        {(item) => (
          <PropertiesDialog
            data={item.data}
            labels={item.labels}
            endpoints={item.endpoints}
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
