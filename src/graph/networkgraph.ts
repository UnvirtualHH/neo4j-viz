import {
  Container,
  type FederatedPointerEvent,
  Graphics,
  type PointData,
} from "pixi.js";
import Edge from "./edge";
import type { ForceLinkInput } from "./layout/force";
import { createForceEngine, type ForceEngine } from "./layout/forceEngine";
import { radialLayout, treeLayout } from "./layout/static";
import {
  drawableRels,
  type GraphData,
  type GraphNode,
  type GraphRel,
} from "./model";
import Node from "./node";
import {
  DARK_GRAPH_THEME,
  ensureDistinctColors,
  type GraphTheme,
  graphTheme,
  LIGHT_GRAPH_THEME,
  renderResolution,
} from "./style";

export type LayoutType = "force" | "radial" | "tree";

export type NetworkGraphEvents = {
  onNodeClick?: (node: Node) => void;
  /** `shift`: Shift was held (expand in place instead of drilling in). */
  onNodeDoubleClick?: (node: Node, info: { shift: boolean }) => void;
  onEdgeClick?: (edge: Edge) => void;
  /**
   * The user drew a link from one node to another (Shift+drag, or a click
   * on the target after `startLink`). `at`: where it ended, on screen.
   */
  onLink?: (from: Node, to: Node, at: PointData) => void;
  /** Drawing a link started (true) or ended, finished or not (false). */
  onLinking?: (active: boolean) => void;
  /** The user started dragging a node. */
  onDragStart?: (node: Node) => void;
  /** The layout has come to rest (simulation cooled down or animation done). */
  onLayoutSettled?: () => void;
};

const TWEEN_MS = 650;
const DOUBLE_CLICK_MS = 260;
/** How long the pointer rests on a node before it is lit up. */
const HOVER_DELAY_MS = 120;
/** How long after leaving a node before the picture brightens again. */
const UNHOVER_DELAY_MS = 180;
/** Duration of a full fade (opacity 0 to 1). */
const FADE_MS = 160;
const DRAG_THRESHOLD = 4;
const PARALLEL_SPACING = 26;
const SETTLED_ALPHA = 0.08;

const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/**
 * The graph on screen. It is the only place that creates Node and Edge
 * objects, owns the layout (d3-force or a static layout with a short
 * animation) and handles dragging and clicking nodes.
 *
 * Call `update()` once per frame (Pixi ticker).
 */
/** A rectangle in graph coordinates. */
type Bounds = { x: number; y: number; width: number; height: number };

/** How far outside the view something may reach and still be drawn. */
const CULL_MARGIN = 60;
/** How far a self loop or a bent line can stick out beyond its nodes. */
const LOOP_REACH = 120;

class NetworkGraph extends Container {
  #nodes = new Map<string, Node>();
  #edges = new Map<string, Edge>();
  #edgeLayer = new Container();
  /** Every relationship's line and arrow, painted together (see Edge). */
  #lines = new Graphics();
  #linesDirty = true;
  /** The view the lines were last painted for (they skip what is outside). */
  #linesView: Bounds | null = null;
  #nodeLayer = new Container();
  #events: NetworkGraphEvents;

  #layout: LayoutType = "force";
  /** The force layout, in a Web Worker where possible. */
  #force: ForceEngine = createForceEngine();
  /** The nodes in the order the force layout knows them. */
  #forceOrder: Node[] = [];
  #forceIndex = new Map<Node, number>();
  #simRunning = false;
  #settledReported = false;
  #tween: {
    from: Map<string, PointData>;
    to: Map<string, PointData>;
    elapsed: number;
  } | null = null;
  #dirty = true;
  #revision = 0;
  #matches: (Node | Edge)[] = [];
  /** Clicked item: keeps its neighbourhood in focus. */
  #selected: Node | Edge | null = null;
  /** Node under the mouse: takes the focus while hovered. */
  #hovered: Node | null = null;
  /** Pending hover change (see #focus). */
  #hoverTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where node and edge opacity is heading; update() fades towards it. */
  #alphaTarget = new Map<Node | Edge, number>();
  /** What is drawn at the current zoom level (see #updateDetail). */
  #detail = {
    resolution: renderResolution(),
    captions: true,
    edgeLabels: true,
    plainNodes: false,
  };

  #drag: {
    node: Node;
    offset: PointData;
    start: PointData;
    moved: boolean;
  } | null = null;
  #suppressTap = false;
  #pendingClick: ReturnType<typeof setTimeout> | null = null;

  /**
   * A relationship being drawn: a line from `from` to the mouse, or to the
   * node under it. `dragging`: started by Shift+drag and ends on release;
   * otherwise it ends with a click on the target.
   */
  #link: {
    from: Node;
    target: Node | null;
    pointer: PointData;
    dragging: boolean;
  } | null = null;
  #linkLine = new Graphics();

  constructor(events: NetworkGraphEvents = {}) {
    super();
    this.#events = events;
    this.addChild(
      this.#lines,
      this.#edgeLayer,
      this.#linkLine,
      this.#nodeLayer
    );
    this.eventMode = "static";
    this.on("globalpointermove", this.#onPointerMove, this);
  }

  // ---------- data ----------

  /** Replaces everything on screen with `graph`. */
  /**
   * Replaces everything on screen.
   * - `centerId`: this node starts in the middle and stays pinned there
   *   (used for drill-down views around one node).
   * - `positions`: put nodes back where they were (returning to an earlier
   *   view); the layout then only settles gently instead of starting over.
   */
  setData(
    graph: GraphData,
    options: {
      centerId?: string;
      positions?: ReadonlyMap<string, PointData>;
    } = {}
  ) {
    this.#clear();
    const { centerId, positions } = options;
    const nodes = [...graph.nodes.values()];
    this.#distinctColors(nodes);
    if (centerId) {
      nodes.sort(
        (a, b) => Number(b.id === centerId) - Number(a.id === centerId)
      );
    }
    // Start on a compact sunflower spiral; the layout spreads it out.
    nodes.forEach((model, i) => {
      const r = 18 * Math.sqrt(i + 0.5);
      const a = i * Math.PI * (3 - Math.sqrt(5));
      const at = positions?.get(model.id) ?? {
        x: model.id === centerId ? 0 : r * Math.cos(a),
        y: model.id === centerId ? 0 : r * Math.sin(a),
      };
      this.#addNode(model, at);
    });
    if (centerId) {
      const center = this.#nodes.get(centerId);
      if (center) {
        center.fx = center.x;
        center.fy = center.y;
      }
    }
    for (const rel of drawableRels(graph)) this.#addEdge(rel);
    this.#afterStructureChange();
    this.#runLayout(positions ? 0.02 : 1);
  }

  /** Where every node is now, to restore the picture later. */
  positions(): Map<string, PointData> {
    const out = new Map<string, PointData>();
    for (const node of this.#nodes.values()) {
      out.set(node.id, { x: node.x, y: node.y });
    }
    return out;
  }

  /**
   * Adds nodes and relationships that are not on screen yet. New nodes appear
   * around `anchorId` (the node that was expanded). Returns how many were new.
   */
  addData(
    graph: GraphData,
    anchorId?: string
  ): { nodes: number; rels: number } {
    const anchor = anchorId ? this.#nodes.get(anchorId) : undefined;
    const fresh = [...graph.nodes.values()].filter(
      (n) => !this.#nodes.has(n.id)
    );
    this.#distinctColors(fresh);
    fresh.forEach((model, i) => {
      const angle = (i / Math.max(fresh.length, 1)) * 2 * Math.PI;
      const center = anchor?.position ?? { x: 0, y: 0 };
      this.#addNode(model, {
        x: center.x + Math.cos(angle) * 90,
        y: center.y + Math.sin(angle) * 90,
      });
    });

    const all: GraphData = {
      nodes: new Map([...this.#nodes].map(([id, n]) => [id, n.model])),
      rels: graph.rels,
    };
    let rels = 0;
    for (const rel of drawableRels(all)) {
      if (this.#edges.has(rel.id)) continue;
      this.#addEdge(rel);
      rels++;
    }

    if (fresh.length || rels) {
      this.#afterStructureChange();
      this.#runLayout(0.5);
    }
    return { nodes: fresh.length, rels };
  }

  /**
   * Adds one node where the user asked for it (a new node). It stays
   * pinned there; dragging moves it like any other.
   */
  addNodeAt(model: GraphNode, at: PointData) {
    if (this.#nodes.has(model.id)) return;
    this.#distinctColors([model]);
    this.#addNode(model, at);
    const node = this.#nodes.get(model.id);
    if (node) {
      node.fx = at.x;
      node.fy = at.y;
    }
    this.#afterStructureChange();
    this.#runLayout(0.2);
  }

  // ---------- drawing a link ----------

  get linking() {
    return this.#link !== null;
  }

  /** Starts a line from `from` that follows the mouse until a node is clicked. */
  startLink(from: Node, options: { dragging?: boolean; at?: PointData } = {}) {
    this.#link = {
      from,
      target: null,
      pointer: options.at ?? { x: from.x, y: from.y },
      dragging: options.dragging ?? false,
    };
    // No hover fading while drawing: every node may be the target.
    clearTimeout(this.#hoverTimer);
    this.#hovered = null;
    this.#applyFocus();
    this.#drawLink();
    this.#events.onLinking?.(true);
  }

  cancelLink() {
    if (!this.#link) return;
    this.#link = null;
    this.#linkLine.clear();
    this.#applyFocus();
    this.#events.onLinking?.(false);
  }

  #finishLink(target: Node | null, at: PointData) {
    const from = this.#link?.from;
    this.cancelLink();
    if (from && target && target !== from && !target.destroyed) {
      this.#events.onLink?.(from, target, at);
    }
  }

  /** The node whose circle contains `point` (graph coordinates), topmost first. */
  #nodeAt(point: PointData): Node | null {
    const nodes = this.#nodeLayer.children as Node[];
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (Math.hypot(point.x - node.x, point.y - node.y) <= node.radius + 4)
        return node;
    }
    return null;
  }

  #drawLink() {
    const g = this.#linkLine;
    g.clear();
    const link = this.#link;
    if (!link) return;
    const { from, target } = link;
    const end = target ? { x: target.x, y: target.y } : link.pointer;
    const angle = Math.atan2(end.y - from.y, end.x - from.x);
    const start = {
      x: from.x + Math.cos(angle) * from.radius,
      y: from.y + Math.sin(angle) * from.radius,
    };
    const tip = target
      ? {
          x: end.x - Math.cos(angle) * (target.radius + 4),
          y: end.y - Math.sin(angle) * (target.radius + 4),
        }
      : end;
    const color = 0x3b82f6;
    g.moveTo(start.x, start.y)
      .lineTo(tip.x, tip.y)
      .stroke({ color, width: 2.5, alpha: 0.9 });
    // Arrow head, so the direction is clear while drawing.
    const head = 11;
    g.moveTo(tip.x, tip.y)
      .lineTo(
        tip.x - Math.cos(angle - 0.45) * head,
        tip.y - Math.sin(angle - 0.45) * head
      )
      .lineTo(
        tip.x - Math.cos(angle + 0.45) * head,
        tip.y - Math.sin(angle + 0.45) * head
      )
      .closePath()
      .fill({ color, alpha: 0.9 });
    g.circle(from.x, from.y, from.radius + 4).stroke({
      color,
      width: 2,
      alpha: 0.7,
    });
    if (target) {
      g.circle(target.x, target.y, target.radius + 4).stroke({
        color,
        width: 3,
      });
    }
  }

  removeNode(id: string) {
    const node = this.#nodes.get(id);
    if (!node) return;
    for (const edge of [...this.#edges.values()]) {
      if (edge.startNode === node || edge.endNode === node)
        this.removeEdge(edge.id);
    }
    this.#nodes.delete(id);
    node.destroy({ children: true });
    this.#afterStructureChange();
  }

  removeEdge(id: string) {
    const edge = this.#edges.get(id);
    if (!edge) return;
    this.#edges.delete(id);
    edge.destroy({ children: true });
    this.#afterStructureChange();
  }

  /** Switches canvas colors (edges, edge labels) between light and dark. */
  setTheme(dark: boolean) {
    const next: GraphTheme = dark ? DARK_GRAPH_THEME : LIGHT_GRAPH_THEME;
    Object.assign(graphTheme, next);
    for (const edge of this.#edges.values()) edge.applyTheme();
    this.#dirty = true;
  }

  /**
   * Keeps the labels on screen apart in color, also when `incoming` nodes
   * bring new labels. Labels already shown come first and, among them,
   * those with more nodes: they keep their color, the others give way.
   */
  #distinctColors(incoming: GraphNode[] = []) {
    const byCount = (models: Iterable<GraphNode>) => {
      const counts = new Map<string, number>();
      for (const model of models) {
        const label = model.labels[0];
        if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      return [...counts].sort((a, b) => b[1] - a[1]).map(([label]) => label);
    };
    const shown = byCount([...this.#nodes.values()].map((n) => n.model));
    const changed = ensureDistinctColors([...shown, ...byCount(incoming)]);
    if (changed.size === 0) return;
    for (const node of this.#nodes.values()) {
      if (changed.has(node.model.labels[0])) node.restyle();
    }
  }

  /** Applies changed label styles (color, size, caption) to all nodes. */
  restyle() {
    this.#revision++;
    // A color picked in the legend may now clash with another label.
    this.#distinctColors();
    for (const node of this.#nodes.values()) node.restyle();
    // Sizes may have changed: let the collision force pick up new radii.
    this.#afterStructureChange();
    if (this.#layout === "force" && this.#nodes.size) {
      this.#force.heat(0.3, true);
      this.#simRunning = true;
      this.#settledReported = true;
    }
  }

  /** Labels on screen with their node count and the property keys seen. */
  /**
   * Every label in the graph with how many nodes carry it. `primary`
   * counts the nodes where it comes first: only that label decides a
   * node's look, so a label that is never first has nothing to style.
   */
  labelSummary(): {
    label: string;
    count: number;
    primary: number;
    keys: string[];
  }[] {
    const byLabel = new Map<
      string,
      { count: number; primary: number; keys: Set<string> }
    >();
    for (const node of this.#nodes.values()) {
      node.model.labels.forEach((label, i) => {
        let entry = byLabel.get(label);
        if (!entry) {
          entry = { count: 0, primary: 0, keys: new Set() };
          byLabel.set(label, entry);
        }
        entry.count++;
        if (i === 0) entry.primary++;
        for (const key of Object.keys(node.model.properties))
          entry.keys.add(key);
      });
    }
    return [...byLabel]
      .map(([label, e]) => ({
        label,
        count: e.count,
        primary: e.primary,
        keys: [...e.keys].sort(),
      }))
      .sort(
        (a, b) =>
          Number(b.primary > 0) - Number(a.primary > 0) ||
          b.count - a.count ||
          a.label.localeCompare(b.label)
      );
  }

  /**
   * Goes up whenever nodes move, come, go or change colour: whoever draws
   * a copy of the graph (the minimap) redraws only when it changed.
   */
  get revision(): number {
    return this.#revision;
  }

  updateNodeModel(model: GraphNode) {
    const node = this.#nodes.get(model.id);
    if (!node) return;
    // A new first label may need a colour of its own.
    this.#distinctColors([model]);
    node.setModel(model);
    this.#revision++;
  }

  updateEdgeModel(model: GraphRel) {
    this.#edges.get(model.id)?.setModel(model);
  }

  getNodes(): Node[] {
    return [...this.#nodes.values()];
  }

  getEdges(): Edge[] {
    return [...this.#edges.values()];
  }

  getNode(id: string) {
    return this.#nodes.get(id);
  }

  get size() {
    return this.#nodes.size;
  }

  // ---------- layout ----------

  get layout() {
    return this.#layout;
  }

  setLayout(layout: LayoutType) {
    this.#layout = layout;
    // A new layout starts fresh: pinned positions from dragging are dropped.
    for (const node of this.#nodes.values()) {
      node.fx = null;
      node.fy = null;
    }
    this.#runLayout(1);
  }

  /** Bounding box of all nodes in graph coordinates (including their size). */
  bounds() {
    if (this.#nodes.size === 0) return null;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const n of this.#nodes.values()) {
      minX = Math.min(minX, n.x - n.radius);
      minY = Math.min(minY, n.y - n.radius);
      maxX = Math.max(maxX, n.x + n.radius);
      maxY = Math.max(maxY, n.y + n.radius);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /** Advances the layout by one frame and redraws what moved. */
  /**
   * Level of detail by zoom: labels that would be unreadably small are
   * hidden, and text textures follow the zoom so letters stay crisp.
   * Only touches the nodes when a threshold is crossed.
   */
  #updateDetail() {
    const zoom = Math.abs(this.worldTransform.a) || 1;
    const base = renderResolution();
    const next = {
      resolution: base * (zoom < 1.4 ? 1 : zoom < 2.8 ? 2 : 4),
      captions: zoom >= 0.35,
      edgeLabels: zoom >= 0.65,
      // Shadows and sheen are below a pixel this far out; plain circles
      // are a third of the shapes to draw.
      plainNodes: zoom < 0.45,
    };
    const d = this.#detail;
    if (
      next.resolution === d.resolution &&
      next.captions === d.captions &&
      next.edgeLabels === d.edgeLabels &&
      next.plainNodes === d.plainNodes
    ) {
      return;
    }
    for (const node of this.#nodes.values()) {
      if (next.resolution !== d.resolution) {
        node.setTextResolution(next.resolution);
      }
      node.setCaptionVisible(next.captions);
      node.setPlain(next.plainNodes);
    }
    for (const edge of this.#edges.values()) {
      if (next.resolution !== d.resolution) {
        edge.setTextResolution(next.resolution);
      }
      edge.labelsEnabled = next.edgeLabels;
    }
    this.#detail = next;
    this.#dirty = true;
  }

  /**
   * Leaves out what lies outside `view` (graph coordinates; null: nothing).
   * With thousands of nodes the GPU spends most of its time on circles and
   * captions nobody can see, so this matters more than anything else.
   */
  #cull(view: Bounds | null) {
    if (!view) {
      for (const node of this.#nodes.values()) node.culled = false;
      for (const edge of this.#edges.values()) edge.cullLabel(null);
      return;
    }
    // Room for shadows, the selection ring and labels sticking out.
    const m = CULL_MARGIN;
    const left = view.x - m;
    const top = view.y - m;
    const right = view.x + view.width + m;
    const bottom = view.y + view.height + m;
    for (const node of this.#nodes.values()) {
      const { x, y } = node.position;
      const r = node.radius;
      node.culled =
        x + r < left || x - r > right || y + r < top || y - r > bottom;
    }
    for (const edge of this.#edges.values()) {
      edge.cullLabel({ left, top, right, bottom });
    }
  }

  /** Draws everything, also what is off screen (for image export). */
  showAll() {
    this.#cull(null);
    this.#linesView = null;
    this.#paintLines();
  }

  /**
   * Call once per frame. `view` is the visible part of the graph in graph
   * coordinates; what lies outside it is not drawn.
   */
  update(deltaMS: number, view: Bounds | null = null) {
    this.#updateDetail();
    this.#stepFade(deltaMS);
    // Nodes may still move under a link being drawn.
    if (this.#link && this.#dirty) this.#drawLink();
    if (this.#tween) {
      this.#tween.elapsed += deltaMS;
      const t = Math.min(this.#tween.elapsed / TWEEN_MS, 1);
      const k = easeInOut(t);
      for (const [id, to] of this.#tween.to) {
        const node = this.#nodes.get(id);
        const from = this.#tween.from.get(id);
        if (!node || !from || node === this.#drag?.node) continue;
        node.position.set(
          from.x + (to.x - from.x) * k,
          from.y + (to.y - from.y) * k
        );
      }
      this.#dirty = true;
      if (t >= 1) {
        this.#tween = null;
        this.#events.onLayoutSettled?.();
      }
    } else if (this.#simRunning) {
      const n = this.#nodes.size;
      const frame = this.#force.poll(n < 200 ? 3 : n < 800 ? 2 : 1);
      if (frame) {
        const { positions, alpha } = frame;
        const dragged = this.#drag?.node;
        this.#forceOrder.forEach((node, i) => {
          if (node === dragged || node.destroyed) return;
          node.position.set(positions[2 * i], positions[2 * i + 1]);
        });
        this.#dirty = true;
        // Report "settled" once the picture has mostly converged, so the
        // view can be fitted while the last small movements still run.
        if (!this.#settledReported && alpha < SETTLED_ALPHA) {
          this.#settledReported = true;
          this.#events.onLayoutSettled?.();
        }
        if (alpha < this.#force.alphaMin && !this.#drag) {
          this.#simRunning = false;
          this.#force.pause();
        }
      }
    }

    if (this.#dirty) {
      this.#orientLoops();
      for (const edge of this.#edges.values()) edge.draw();
      this.#dirty = false;
      this.#revision++;
    }
    // Lines outside the view are left out, so moving the view repaints them.
    const last = this.#linesView;
    if (
      !last !== !view ||
      (last &&
        view &&
        (last.x !== view.x ||
          last.y !== view.y ||
          last.width !== view.width ||
          last.height !== view.height))
    ) {
      this.#linesView = view && { ...view };
      this.#linesDirty = true;
    }
    if (this.#linesDirty) this.#paintLines();
    this.#cull(view);
  }

  /**
   * Paints all lines and arrows into one Graphics. Each stroke or fill call
   * costs about as much as the shapes in it, so relationships that look the
   * same are traced together and painted with one call per look: faded ones
   * first, highlighted ones last so they lie on top.
   */
  #paintLines() {
    this.#linesDirty = false;
    const view = this.#linesView;
    const m = CULL_MARGIN;
    const groups = new Map<string, { rank: number; edges: Edge[] }>();
    for (const edge of this.#edges.values()) {
      if (view) {
        // Skip lines whose two ends lie beyond the same side of the view.
        const a = edge.startNode.position;
        const b = edge.endNode.position;
        const reach = LOOP_REACH;
        if (
          (a.x < view.x - m - reach && b.x < view.x - m - reach) ||
          (a.y < view.y - m - reach && b.y < view.y - m - reach) ||
          (a.x > view.x + view.width + m + reach &&
            b.x > view.x + view.width + m + reach) ||
          (a.y > view.y + view.height + m + reach &&
            b.y > view.y + view.height + m + reach)
        ) {
          continue;
        }
      }
      const { color, width, alpha } = edge.style;
      const rank = edge.emphasized ? 2 : alpha < 1 ? 0 : 1;
      const key = `${rank}|${color}|${width}|${alpha}`;
      let group = groups.get(key);
      if (!group) {
        group = { rank, edges: [] };
        groups.set(key, group);
      }
      group.edges.push(edge);
    }
    const g = this.#lines;
    g.clear();
    const ordered = [...groups.values()].sort((a, b) => a.rank - b.rank);
    for (const { edges } of ordered) {
      const { color, width, alpha } = edges[0].style;
      for (const edge of edges) edge.traceLine(g);
      // Butt caps: round ones cost twice the triangles and can't be seen
      // on lines this thin; miter joins suit the gently curved ones.
      g.stroke({ color, width, alpha, cap: "butt", join: "miter" });
      for (const edge of edges) edge.traceArrow(g);
      g.fill({ color, alpha });
    }
  }

  #runLayout(alpha: number) {
    this.#tween = null;
    this.#simRunning = false;
    this.#force.pause();
    if (this.#nodes.size === 0) return;

    if (this.#layout === "force") {
      // Start from where the nodes are now (another layout may have moved
      // them) and with the pins as they are.
      this.#syncForce();
      this.#force.alphaTarget(0);
      this.#force.heat(alpha);
      this.#simRunning = true;
      this.#settledReported = false;
      return;
    }

    const ids = [...this.#nodes.keys()];
    const links = this.getEdges().map((e) => ({
      startId: e.startNode.id,
      endId: e.endNode.id,
    }));
    const to =
      this.#layout === "radial"
        ? radialLayout(ids, links)
        : treeLayout(ids, links);
    const from = new Map(
      this.getNodes().map((n) => [n.id, { x: n.x, y: n.y }] as const)
    );
    this.#tween = { from, to, elapsed: 0 };
  }

  /** Hands the force layout the nodes as they are now: places, pins, sizes. */
  #syncForce() {
    this.#forceOrder = this.getNodes();
    this.#forceIndex = new Map(this.#forceOrder.map((n, i) => [n, i]));
    const links: ForceLinkInput[] = [];
    for (const edge of this.#edges.values()) {
      if (edge.startNode === edge.endNode) continue;
      const source = this.#forceIndex.get(edge.startNode);
      const target = this.#forceIndex.get(edge.endNode);
      if (source !== undefined && target !== undefined)
        links.push([source, target]);
    }
    this.#force.setGraph(
      this.#forceOrder.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        fx: n.fx,
        fy: n.fy,
        radius: n.radius,
      })),
      links
    );
  }

  #afterStructureChange() {
    this.#syncForce();
    this.#assignBends();
    this.#dirty = true;
    this.#linesDirty = true;
    // Removed items must not stay in focus; new ones join the current fade.
    if (this.#selected?.destroyed) this.#selected = null;
    if (this.#hovered?.destroyed) this.#hovered = null;
    this.#applyFocus();
  }

  /** Points self loops away from the node's other relationships. */
  #orientLoops() {
    for (const edge of this.#edges.values()) {
      if (edge.startNode !== edge.endNode) continue;
      const node = edge.startNode;
      let sx = 0;
      let sy = 0;
      for (const other of this.#edges.values()) {
        if (other === edge) continue;
        const peer =
          other.startNode === node
            ? other.endNode
            : other.endNode === node
              ? other.startNode
              : null;
        if (!peer || peer === node) continue;
        const len = Math.hypot(peer.x - node.x, peer.y - node.y) || 1;
        sx += (peer.x - node.x) / len;
        sy += (peer.y - node.y) / len;
      }
      edge.loopAngle =
        Math.hypot(sx, sy) < 0.01 ? -Math.PI / 2 : Math.atan2(-sy, -sx);
    }
  }

  /** Spreads several relationships between the same two nodes apart. */
  #assignBends() {
    const groups = new Map<string, Edge[]>();
    for (const edge of this.#edges.values()) {
      const a = edge.startNode.id;
      const b = edge.endNode.id;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const group = groups.get(key);
      if (group) group.push(edge);
      else groups.set(key, [edge]);
    }
    for (const group of groups.values()) {
      group.forEach((edge, i) => {
        const offset = (i - (group.length - 1) / 2) * PARALLEL_SPACING;
        // Offsets are meant in the direction "smaller id → bigger id"; an edge
        // that runs the other way sees its normal flipped.
        const canonical = edge.startNode.id < edge.endNode.id;
        edge.bend = canonical ? offset : -offset;
      });
    }
  }

  // ---------- search & selection ----------

  /** Highlights nodes and relationships containing `term`. Returns the count. */
  highlight(term: string): number {
    const needle = term.trim().toLowerCase();
    const matches = (values: unknown[]) =>
      needle !== "" &&
      values.some((v) => v != null && String(v).toLowerCase().includes(needle));
    const nodeHits: Node[] = [];
    const edgeHits: Edge[] = [];
    for (const node of this.#nodes.values()) {
      const hit = matches([
        node.label,
        ...node.model.labels,
        ...Object.values(node.model.properties),
      ]);
      node.setHighlight(hit);
      if (hit) nodeHits.push(node);
    }
    for (const edge of this.#edges.values()) {
      const hit = matches([
        edge.model.type,
        ...Object.values(edge.model.properties),
      ]);
      edge.setHighlight(hit);
      if (hit) edgeHits.push(edge);
    }
    // Order for jumping through matches: nodes whose caption matches first
    // (that is usually who you are looking for), then other nodes, then
    // relationships. Within each group from left to right, top to bottom.
    const byPosition = (a: Node, b: Node) => a.y - b.y || a.x - b.x;
    const captionHit = (n: Node) => n.label.toLowerCase().includes(needle);
    this.#matches = [
      ...nodeHits.filter(captionHit).sort(byPosition),
      ...nodeHits.filter((n) => !captionHit(n)).sort(byPosition),
      ...edgeHits,
    ];
    const count = this.#matches.length;
    return count;
  }

  /** Where the n-th search match is right now (it may still be moving). */
  matchAt(index: number): { id: string; x: number; y: number } | null {
    const item = this.#matches[index];
    if (!item || item.destroyed) return null;
    if (item instanceof Node) return { id: item.id, x: item.x, y: item.y };
    const a = item.startNode.position;
    const b = item.endNode.position;
    return { id: item.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  /** Marks the clicked item and fades everything not connected to it. */
  select(id: string | null) {
    for (const node of this.#nodes.values()) node.setSelected(node.id === id);
    for (const edge of this.#edges.values()) edge.setSelected(edge.id === id);
    this.#selected =
      id === null ? null : (this.#nodes.get(id) ?? this.#edges.get(id) ?? null);
    this.#applyFocus();
  }

  // ---------- creation & interaction ----------

  #addNode(model: GraphNode, at: PointData) {
    const node = new Node(model);
    node.position.set(at.x, at.y);
    node.on("pointerdown", (e) => this.#onNodeDown(node, e));
    node.on("pointerup", () => this.#endDrag());
    node.on("pointerupoutside", () => this.#endDrag());
    // Only the main button clicks: a right click opens the context menu.
    node.on("pointertap", (e) => {
      if (e.button === 0) this.#onNodeTap(node, e.shiftKey);
    });
    node.on("pointerover", () => this.#focus(node));
    node.on("pointerout", () => this.#focus(null));
    node.setTextResolution(this.#detail.resolution);
    node.setCaptionVisible(this.#detail.captions);
    node.setPlain(this.#detail.plainNodes);
    this.#nodes.set(model.id, node);
    this.#nodeLayer.addChild(node);
  }

  #addEdge(rel: GraphRel) {
    const start = this.#nodes.get(rel.startId);
    const end = this.#nodes.get(rel.endId);
    if (!start || !end) return;
    const edge = new Edge(rel, start, end);
    edge.setTextResolution(this.#detail.resolution);
    edge.labelsEnabled = this.#detail.edgeLabels;
    edge.onChanged = () => {
      this.#linesDirty = true;
    };
    edge.on("pointerdown", (e) => e.stopPropagation());
    edge.on("pointertap", (e) => {
      if (e.button === 0) this.#events.onEdgeClick?.(edge);
    });
    this.#edges.set(rel.id, edge);
    this.#edgeLayer.addChild(edge);
  }

  /**
   * Hovering a node brings it and its neighbours forward and fades the
   * rest, so its connections are easy to follow. Without a hover the
   * selected item (if any) keeps that focus.
   */
  #focus(node: Node | null) {
    clearTimeout(this.#hoverTimer);
    // While dragging or drawing a link, the picture stays as it is.
    if (this.#drag || this.#link) return;
    if (node === this.#hovered) return;
    // Only a pointer that rests on a node lights it up, and leaving waits
    // a moment for the next node: sweeping across a dense tree would
    // otherwise flash the whole picture with every node it passes.
    this.#hoverTimer = setTimeout(
      () => {
        if (this.#drag || this.#link) return;
        this.#hovered = node?.destroyed ? null : node;
        this.#applyFocus();
      },
      node ? HOVER_DELAY_MS : UNHOVER_DELAY_MS
    );
  }

  /** Sets where an item's opacity should go; update() fades it there. */
  #fadeTo(item: Node | Edge, alpha: number) {
    if (item.alpha === alpha) this.#alphaTarget.delete(item);
    else this.#alphaTarget.set(item, alpha);
  }

  /** One frame of the fade started by #applyFocus. */
  #stepFade(deltaMS: number) {
    if (this.#alphaTarget.size === 0) return;
    const step = deltaMS / FADE_MS;
    let edgesChanged = false;
    for (const [item, target] of this.#alphaTarget) {
      if (item.destroyed) {
        this.#alphaTarget.delete(item);
        continue;
      }
      // A dragged node keeps the look the drag gave it.
      if (item === this.#drag?.node) continue;
      const diff = target - item.alpha;
      const next =
        Math.abs(diff) <= step ? target : item.alpha + Math.sign(diff) * step;
      item.alpha = next;
      if (next === target) this.#alphaTarget.delete(item);
      if (item instanceof Edge) edgesChanged = true;
    }
    // Edge lines are painted in one batch from their alpha.
    if (edgesChanged) this.#linesDirty = true;
  }

  #applyFocus() {
    this.#linesDirty = true;
    // Drawing a link shows every node at full strength: any may be the target.
    const item = this.#link ? null : (this.#hovered ?? this.#selected);
    if (!item) {
      for (const n of this.#nodes.values()) this.#fadeTo(n, 1);
      for (const e of this.#edges.values()) this.#fadeTo(e, 1);
      return;
    }
    const near = new Set<Node>();
    if (item instanceof Node) near.add(item);
    else near.add(item.startNode).add(item.endNode);
    for (const e of this.#edges.values()) {
      const lit =
        item instanceof Node
          ? e.startNode === item || e.endNode === item
          : e === item;
      if (lit && item instanceof Node) {
        near.add(e.startNode);
        near.add(e.endNode);
      }
      this.#fadeTo(e, lit ? 1 : 0.12);
    }
    for (const n of this.#nodes.values())
      this.#fadeTo(n, near.has(n) ? 1 : 0.25);
  }

  #onNodeDown(node: Node, e: FederatedPointerEvent) {
    // Keep the viewport from panning while a node is dragged.
    e.stopPropagation();
    if (e.button !== 0) return;
    // Shift+drag from a node draws a relationship instead of moving it.
    if (e.shiftKey && !this.#link) {
      this.startLink(node, { dragging: true, at: this.toLocal(e.global) });
      this.#suppressTap = true;
      return;
    }
    const local = this.toLocal(e.global);
    this.#drag = {
      node,
      offset: { x: local.x - node.x, y: local.y - node.y },
      start: { x: e.global.x, y: e.global.y },
      moved: false,
    };
    this.#suppressTap = false;
  }

  #onPointerMove(e: FederatedPointerEvent) {
    if (this.#link) {
      const local = this.toLocal(e.global);
      const over = this.#nodeAt(local);
      this.#link.pointer = local;
      this.#link.target = over === this.#link.from ? null : over;
      this.#drawLink();
      return;
    }
    const drag = this.#drag;
    if (!drag) return;
    if (!drag.moved) {
      const dist = Math.hypot(
        e.global.x - drag.start.x,
        e.global.y - drag.start.y
      );
      if (dist < DRAG_THRESHOLD) return;
      drag.moved = true;
      this.#events.onDragStart?.(drag.node);
      drag.node.cursor = "grabbing";
      drag.node.alpha = 0.85;
      if (this.#layout === "force") {
        this.#force.alphaTarget(0.25);
        this.#force.heat(0.25, true);
        this.#simRunning = true;
      }
    }
    const local = this.toLocal(e.global);
    const x = local.x - drag.offset.x;
    const y = local.y - drag.offset.y;
    drag.node.position.set(x, y);
    // Pinned where it was dropped, like in Neo4j Browser.
    drag.node.fx = x;
    drag.node.fy = y;
    const index = this.#forceIndex.get(drag.node);
    if (index !== undefined) this.#force.pin(index, x, y);
    this.#dirty = true;
  }

  #endDrag() {
    if (this.#link?.dragging) {
      const { target, pointer } = this.#link;
      this.#finishLink(target, this.toGlobal(pointer));
      return;
    }
    const drag = this.#drag;
    if (!drag) return;
    this.#drag = null;
    if (drag.moved) {
      this.#suppressTap = true;
      drag.node.cursor = "pointer";
      drag.node.alpha = 1;
      this.#force.alphaTarget(0);
    }
  }

  #onNodeTap(node: Node, shift: boolean) {
    // Drawing a link: the clicked node is the target.
    if (this.#link && !this.#link.dragging) {
      this.#finishLink(node, this.toGlobal(node.position));
      return;
    }
    if (this.#suppressTap) {
      this.#suppressTap = false;
      return;
    }
    if (this.#pendingClick) {
      clearTimeout(this.#pendingClick);
      this.#pendingClick = null;
      this.#events.onNodeDoubleClick?.(node, { shift });
      return;
    }
    this.#pendingClick = setTimeout(() => {
      this.#pendingClick = null;
      if (!node.destroyed) this.#events.onNodeClick?.(node);
    }, DOUBLE_CLICK_MS);
  }

  #clear() {
    clearTimeout(this.#hoverTimer);
    this.#alphaTarget.clear();
    this.cancelLink();
    this.#tween = null;
    this.#simRunning = false;
    this.#drag = null;
    for (const edge of this.#edges.values()) edge.destroy({ children: true });
    for (const node of this.#nodes.values()) node.destroy({ children: true });
    this.#edges.clear();
    this.#nodes.clear();
    this.#afterStructureChange();
  }

  override destroy(options?: Parameters<Container["destroy"]>[0]) {
    if (this.#pendingClick) clearTimeout(this.#pendingClick);
    this.#force.destroy();
    this.#forceOrder = [];
    super.destroy(options);
  }
}

export default NetworkGraph;
