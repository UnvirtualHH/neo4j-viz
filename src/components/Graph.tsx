import { Application, type Container, type PointData } from "pixi.js";
import { Viewport } from "pixi-viewport";
import {
  type Component,
  createEffect,
  createSignal,
  onSettled,
  Show,
} from "solid-js";
import { useAppContext } from "../AppContext";
import Edge from "../graph/edge";
import {
  emptyGraph,
  type GraphData,
  type GraphNode,
  type GraphRel,
} from "../graph/model";
import NetworkGraph, { type LayoutType } from "../graph/networkgraph";
import Node from "../graph/node";
import { captionFor, graphTheme, renderResolution } from "../graph/style";
import {
  buildPropertyPatch,
  createNode,
  createRelationship,
  deleteByElementId,
  getFullSchema,
  getNeighbours,
  getRelationshipsOf,
  retypeRelationship,
  splitLabels,
  updateNodeLabels,
  updateNodeProperties,
  updateRelationshipProperties,
} from "../service/cypher";
import { useSetting } from "../store/settings";
import { isDark } from "../store/theme";
import { provideView } from "../store/view";
import debounce from "../utils/debounce";
import { createUndoStack, type UndoStep } from "../utils/undoStack";
import ConfirmDialog from "./dialog/ConfirmDialog";
import Breadcrumbs from "./graph/Breadcrumbs";
import ExportControl from "./graph/ExportControl";
import GraphMenu, { type GraphMenuItem } from "./graph/GraphMenu";
import LayoutSwitcher from "./graph/LayoutSwitcher";
import Legend, { type LegendEntry } from "./graph/Legend";
import createMinimap, { type Minimap } from "./graph/minimap";
import PropertiesDialog, { type SaveChange } from "./graph/PropertiesDialog";
import QuickForm from "./graph/QuickForm";
import ZoomControl from "./graph/ZoomControl";
import { LayoutList, Orbit, Plus, Trash, Workflow } from "./icons";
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

type ScreenPoint = { x: number; y: number };

/** Right-click menu: where, and on what (null: empty space). */
type MenuState = {
  at: ScreenPoint;
  world: PointData;
  target: Node | Edge | null;
};

/** The small form for a new node, or for the type of a new relationship. */
type FormState =
  | { kind: "node"; at: ScreenPoint; world: PointData }
  | { kind: "link"; at: ScreenPoint; from: Node; to: Node };

const Graph: Component<{ data: GraphData }> = (props) => {
  const { t } = useAppContext();
  const [selectedLayout, setSelectedLayout] = createSignal<LayoutType>("force");
  const [ready, setReady] = createSignal(false);
  const [matchCount, setMatchCount] = createSignal(0);
  /** Which search match was jumped to last (null: none yet). */
  const [matchIndex, setMatchIndex] = createSignal<number | null>(null);
  const [zoomLevel, setZoomLevel] = createSignal(1);
  const [inspected, setInspected] = createSignal<Inspected | null>(null);
  const [menu, setMenu] = createSignal<MenuState | null>(null);
  const [form, setForm] = createSignal<FormState | null>(null);
  const [linking, setLinking] = createSignal(false);
  const [toDelete, setToDelete] = createSignal<Inspected | null>(null);
  /** Labels and relationship types in the database, offered while typing. */
  const [schema, setSchema] = createSignal({
    labels: [] as string[],
    types: [] as string[],
  });
  /** Short message at the bottom, optionally with a button (Undo). */
  const [notice, setNotice] = createSignal<{
    text: string;
    action?: { label: string; run: () => void };
  } | null>(null);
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
    onLink: (from, to, at) => openLinkForm(from, to, at),
    onLinking: setLinking,
    onLayoutSettled: () => {
      if (fitPending) {
        fitPending = false;
        fitView(true);
      }
    },
  });

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const flash = (text: string, action?: { label: string; run: () => void }) => {
    setNotice({ text, action });
    clearTimeout(noticeTimer);
    // With a button it stays longer, so there is time to press it.
    noticeTimer = setTimeout(() => setNotice(null), action ? 6000 : 2500);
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

  const nodeItem = (node: Node): Inspected => ({
    kind: "node",
    id: node.id,
    title: node.model.labels.join(", ") || "Node",
    labels: node.model.labels,
    data: node.model.properties,
  });

  function inspectNode(node: Node) {
    graph.select(node.id);
    setInspected(nodeItem(node));
    void loadSchema();
  }

  function inspectEdge(edge: Edge) {
    graph.select(edge.id);
    setInspected(edgeItem(edge));
    void loadSchema();
  }

  function edgeItem(edge: Edge): Inspected {
    return {
      kind: "relationship",
      id: edge.id,
      title: edge.model.type,
      labels: [edge.model.type],
      endpoints: [edge.model.startId, edge.model.endId].map((id) => {
        const end = graph.getNode(id);
        return end ? captionFor(end.model) : "?";
      }) as [string, string],
      data: edge.model.properties,
    };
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

  // ---------- creating and linking ----------

  async function loadSchema() {
    try {
      const found = await getFullSchema();
      setSchema({ labels: found.labels, types: found.relationshipTypes });
    } catch (err) {
      console.error(err);
    }
  }

  const failed = (err: unknown) => {
    console.error(err);
    return t("edit.failed", {
      message: err instanceof Error ? err.message : String(err),
    });
  };

  function openNodeForm(at: ScreenPoint, world: PointData) {
    graph.cancelLink();
    void loadSchema();
    setForm({ kind: "node", at, world });
  }

  /** "+" button: a new node in the middle of the view. */
  function newNodeInView() {
    if (!viewport) return;
    const center = viewport.center;
    openNodeForm(
      { x: window.innerWidth / 2 - 140, y: window.innerHeight / 2 - 80 },
      graph.toLocal(viewport.toGlobal(center))
    );
  }

  function openLinkForm(from: Node, to: Node, at: ScreenPoint) {
    void loadSchema();
    setForm({ kind: "link", at, from, to });
  }

  async function submitNode(
    values: Record<string, string>,
    world: PointData
  ): Promise<string | undefined> {
    const labels = splitLabels(values.labels ?? "");
    if (labels.length === 0) return t("edit.labelMissing");
    const name = values.name?.trim();
    try {
      const model = await createNode(labels, name ? { name } : {});
      showNode(model, world);
      setForm(null);
      offerUndo(t("edit.nodeCreated"), {
        label: t("undo.createNode", { name: captionFor(model) }),
        undo: () => deleteForUndo("node", model.id),
      });
      const node = graph.getNode(model.id);
      if (node) inspectNode(node);
    } catch (err) {
      return failed(err);
    }
  }

  async function submitLink(
    values: Record<string, string>,
    from: Node,
    to: Node
  ): Promise<string | undefined> {
    const type = values.type?.trim();
    if (!type) return t("edit.typeMissing");
    try {
      const rel = await createRelationship(from.id, to.id, type);
      showRel(rel);
      setForm(null);
      offerUndo(t("edit.relCreated"), {
        label: t("undo.createRel", { name: rel.type }),
        undo: () => deleteForUndo("relationship", rel.id),
      });
    } catch (err) {
      return failed(err);
    }
  }

  async function confirmDelete(item: Inspected) {
    setToDelete(null);
    try {
      // What is needed to bring it back: the element itself, where it was,
      // and for a node all its relationships in the database.
      const node = item.kind === "node" ? graph.getNode(item.id) : undefined;
      const nodeModel: GraphNode = node?.model ?? {
        id: item.id,
        labels: item.labels,
        properties: item.data,
      };
      const at = node ? { x: node.x, y: node.y } : undefined;
      const rels =
        item.kind === "node"
          ? await getRelationshipsOf(item.id)
          : graph
              .getEdges()
              .filter((e) => e.id === item.id)
              .map((e) => e.model);

      await deleteByElementId(item.kind, item.id);
      if (inspected()?.id === item.id) setInspected(null);
      graph.select(null);
      removeItem(item);

      offerUndo(t("edit.deleted"), {
        label:
          item.kind === "node"
            ? t("undo.deleteNode", { name: captionFor(nodeModel) })
            : t("undo.deleteRel", { name: item.title }),
        undo: async () => {
          if (item.kind === "node") {
            const restored = await createNode(
              nodeModel.labels,
              nodeModel.properties
            );
            undo.rename(nodeModel.id, restored.id);
            showNode(restored, at);
          }
          await restoreRels(rels);
        },
      });
    } catch (err) {
      flash(failed(err));
    }
  }

  // ---------- undo ----------

  const undo = createUndoStack();

  /** Remembers a step and offers to take it back right in the notice. */
  function offerUndo(text: string, step: UndoStep) {
    undo.push(step);
    flash(text, { label: t("undo.button"), run: () => void undoLast() });
  }

  /** Ctrl+Z, or the button in the notice: takes back the newest step. */
  async function undoLast() {
    const step = undo.pop();
    if (!step) {
      flash(t("undo.nothing"));
      return;
    }
    try {
      await step.undo();
      flash(t("undo.done", { what: step.label }));
    } catch (err) {
      flash(failed(err));
    }
  }

  /** Taking back a creation: delete it again (under its current id). */
  async function deleteForUndo(kind: "node" | "relationship", id: string) {
    const current = undo.resolve(id);
    await deleteByElementId(kind, current);
    if (inspected()?.id === current) setInspected(null);
    removeItem({ kind, id: current });
  }

  /** Creates relationships again; ends that no longer exist are skipped. */
  async function restoreRels(rels: GraphRel[]) {
    for (const rel of rels) {
      try {
        const restored = await createRelationship(
          undo.resolve(rel.startId),
          undo.resolve(rel.endId),
          rel.type,
          rel.properties
        );
        undo.rename(rel.id, restored.id);
        showRel(restored);
      } catch (err) {
        console.warn("Relationship not restored", rel, err);
      }
    }
  }

  /** Puts a node (new or restored) on screen and into the current level. */
  function showNode(model: GraphNode, at?: PointData) {
    if (at) {
      graph.addNodeAt(model, at);
    } else {
      const data = emptyGraph();
      data.nodes.set(model.id, model);
      graph.addData(data);
    }
    trail().at(-1)?.data.nodes.set(model.id, model);
    refreshLegend();
    minimap?.draw();
  }

  /** Shows a relationship if both its nodes are on screen. */
  function showRel(rel: GraphRel) {
    const data = emptyGraph();
    data.rels.set(rel.id, rel);
    graph.addData(data);
    const level = trail().at(-1)?.data;
    if (level?.nodes.has(rel.startId) && level.nodes.has(rel.endId)) {
      level.rels.set(rel.id, rel);
    }
    minimap?.draw();
  }

  /** Right-click on the canvas: what is under the mouse decides the menu. */
  function openMenu(event: MouseEvent) {
    event.preventDefault();
    if (graph.linking) {
      graph.cancelLink();
      return;
    }
    let hit: Container | null = pixiApp.renderer.events.rootBoundary.hitTest(
      event.offsetX,
      event.offsetY
    );
    let target: Node | Edge | null = null;
    while (hit) {
      if (hit instanceof Node || hit instanceof Edge) {
        target = hit;
        break;
      }
      hit = hit.parent;
    }
    setForm(null);
    setMenu({
      at: { x: event.clientX, y: event.clientY },
      world: graph.toLocal({ x: event.offsetX, y: event.offsetY }),
      target,
    });
  }

  function menuItems(state: MenuState): GraphMenuItem[] {
    const target = state.target;
    if (target instanceof Node) {
      return [
        {
          label: t("edit.properties"),
          icon: <LayoutList size={14} />,
          onSelect: () => inspectNode(target),
        },
        {
          label: t("edit.connect"),
          icon: <Workflow size={14} />,
          onSelect: () => graph.startLink(target, { at: state.world }),
        },
        {
          label: t("edit.expand"),
          icon: <Orbit size={14} />,
          onSelect: () => expand(target),
        },
        {
          label: t("edit.delete"),
          icon: <Trash size={14} />,
          danger: true,
          onSelect: () => setToDelete(nodeItem(target)),
        },
      ];
    }
    if (target instanceof Edge) {
      return [
        {
          label: t("edit.properties"),
          icon: <LayoutList size={14} />,
          onSelect: () => inspectEdge(target),
        },
        {
          label: t("edit.delete"),
          icon: <Trash size={14} />,
          danger: true,
          onSelect: () => setToDelete(edgeItem(target)),
        },
      ];
    }
    return [
      {
        label: t("edit.newNodeHere"),
        icon: <Plus size={14} />,
        onSelect: () => openNodeForm(state.at, state.world),
      },
    ];
  }

  const menuTitle = (state: MenuState) =>
    state.target instanceof Node
      ? captionFor(state.target.model)
      : state.target instanceof Edge
        ? state.target.model.type
        : undefined;

  const deleteQuestion = (item: Inspected) =>
    item.kind === "node"
      ? t("edit.deleteNode", {
          name: captionFor({
            id: item.id,
            labels: item.labels,
            properties: item.data,
          }),
        })
      : t("edit.deleteRel", { name: item.title });

  /**
   * Writes what the dialog saves. Unless it is itself an undo, it offers
   * to take the change back: the opposite change, built from the values
   * before saving, goes onto the undo list.
   */
  async function saveProperties(
    item: Inspected,
    change: SaveChange,
    record = true
  ) {
    const { updates, toRemove } = change;
    const wasOpen = inspected()?.id === item.id;
    /** The element as it is after saving, for the opposite change. */
    let after: Inspected;
    if (item.kind === "node") {
      const labels = change.labels ?? item.labels;
      if (change.labels) {
        await updateNodeLabels(
          item.id,
          labels.filter((l) => !item.labels.includes(l)),
          item.labels.filter((l) => !labels.includes(l))
        );
      }
      await updateNodeProperties(item.id, updates, toRemove, item.data);
      const node = graph.getNode(item.id);
      const model: GraphNode = {
        ...(node?.model ?? { id: item.id }),
        labels,
        properties: updates,
      };
      graph.updateNodeModel(model);
      for (const { data } of trail()) {
        if (data.nodes.has(item.id)) data.nodes.set(item.id, model);
      }
      after = { ...item, labels, data: updates, title: captionFor(model) };
      if (wasOpen) setInspected(after);
    } else if (change.type) {
      // A new type means a new relationship (and a new id).
      const rel = await retypeRelationship(
        item.id,
        change.type,
        buildPropertyPatch(updates, [], item.data)
      );
      undo.rename(item.id, rel.id);
      removeItem(item);
      showRel(rel);
      after = { ...item, id: rel.id, labels: [rel.type], data: updates };
      const edge = graph.getEdges().find((e) => e.id === rel.id);
      if (wasOpen) {
        if (edge) inspectEdge(edge);
        else setInspected(null);
      }
    } else {
      await updateRelationshipProperties(item.id, updates, toRemove, item.data);
      const edge = graph.getEdges().find((e) => e.id === item.id);
      if (edge) graph.updateEdgeModel({ ...edge.model, properties: updates });
      after = { ...item, data: updates };
      if (wasOpen) setInspected(after);
    }
    refreshLegend();
    if (!record) return;

    // Back to the values before: added keys go, removed ones return.
    const reverse: SaveChange = {
      updates: item.data,
      toRemove: Object.keys(updates).filter((k) => !(k in item.data)),
    };
    if (change.labels) reverse.labels = item.labels;
    if (change.type) reverse.type = item.labels[0];
    offerUndo(t("graph.saved"), {
      label: t("undo.edit", {
        name:
          item.kind === "node"
            ? captionFor({
                id: item.id,
                labels: item.labels,
                properties: item.data,
              })
            : item.labels[0],
      }),
      undo: () =>
        saveProperties(
          { ...after, id: undo.resolve(after.id) },
          reverse,
          false
        ),
    });
  }

  function removeItem(item: Pick<Inspected, "kind" | "id">) {
    if (item.kind === "node") graph.removeNode(item.id);
    else graph.removeEdge(item.id);
    // Gone from every level of the drill-down path too, so going back
    // does not bring it back.
    for (const { data } of trail()) {
      if (item.kind === "relationship") {
        data.rels.delete(item.id);
        continue;
      }
      data.nodes.delete(item.id);
      for (const [id, rel] of data.rels) {
        if (rel.startId === item.id || rel.endId === item.id)
          data.rels.delete(id);
      }
    }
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
      // A click on empty space ends drawing a link, or closes the selection.
      if (e.event.target === viewport && graph.linking) {
        graph.cancelLink();
        return;
      }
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
    canvasRef.addEventListener("contextmenu", openMenu, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && graph.linking) graph.cancelLink();
        // Ctrl+Z (Cmd+Z): take back the last create or delete, unless the
        // keys are meant for a text field.
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          event.key.toLowerCase() === "z" &&
          !isTyping(event.target)
        ) {
          event.preventDefault();
          void undoLast();
        }
      },
      { signal }
    );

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
    const unprovide = provideView(() => {
      const nodes = graph.getNodes();
      return {
        nodes: nodes.map((n) => n.id),
        relationships: graph.getEdges().map((e) => e.id),
        labels: [...new Set(nodes.flatMap((n) => n.model.labels))].sort(),
      };
    });
    return () => {
      unprovide();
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

      <Show when={ready()}>
        <div class="absolute top-[136px] left-3 z-50 flex flex-col bg-white/90 rounded-md shadow p-1">
          <button
            type="button"
            class="w-8 h-8 flex items-center justify-center rounded bg-gray-100 hover:bg-gray-200 text-gray-700"
            title={t("edit.newNodeHint")}
            onClick={newNodeInView}
          >
            <Plus size={18} stroke-width={1.5} />
          </button>
        </div>
      </Show>

      <Show when={linking()}>
        <div class="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-blue-600 px-3 py-1.5 text-xs text-white shadow">
          {t("edit.connectHint")}
        </div>
      </Show>

      <Show when={menu()} keyed>
        {(state) => (
          <GraphMenu
            at={state.at}
            title={menuTitle(state)}
            items={menuItems(state)}
            onClose={() => setMenu(null)}
          />
        )}
      </Show>

      <Show when={form()} keyed>
        {(state) =>
          state.kind === "node" ? (
            <QuickForm
              at={state.at}
              title={t("edit.newNode")}
              fields={[
                {
                  name: "labels",
                  placeholder: t("edit.labels"),
                  suggestions: schema().labels,
                },
                { name: "name", placeholder: t("edit.name") },
              ]}
              submitLabel={t("edit.create")}
              cancelLabel={t("dialog.cancel")}
              onSubmit={(values) => submitNode(values, state.world)}
              onCancel={() => setForm(null)}
            />
          ) : (
            <QuickForm
              at={state.at}
              title={t("edit.newRelationship")}
              subtitle={`${captionFor(state.from.model)} → ${captionFor(state.to.model)}`}
              fields={[
                {
                  name: "type",
                  placeholder: t("edit.relType"),
                  suggestions: schema().types,
                  mono: true,
                },
              ]}
              submitLabel={t("edit.create")}
              cancelLabel={t("dialog.cancel")}
              onSubmit={(values) => submitLink(values, state.from, state.to)}
              onCancel={() => setForm(null)}
            />
          )
        }
      </Show>

      <Show when={toDelete()} keyed>
        {(item) => (
          <ConfirmDialog
            message={deleteQuestion(item)}
            onCancel={() => setToDelete(null)}
            onConfirm={() => confirmDelete(item)}
          />
        )}
      </Show>

      <Show when={notice()}>
        {(current) => (
          <div class="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-lg bg-slate-800/90 px-3 py-1.5 text-xs text-white shadow">
            {current().text}
            <Show when={current().action}>
              {(action) => (
                <button
                  type="button"
                  class="font-semibold text-blue-300 hover:text-blue-200"
                  onClick={() => {
                    setNotice(null);
                    action().run();
                  }}
                >
                  {action().label}
                </button>
              )}
            </Show>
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
            suggestions={schema()}
            onDelete={() => setToDelete(item)}
            onSave={(change) =>
              saveProperties(item, change).catch((err) => {
                console.error(err);
                flash(failed(err));
              })
            }
          />
        )}
      </Show>
    </>
  );
};

export default Graph;
