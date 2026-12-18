import { Container, type Graphics, Polygon, Text } from "pixi.js";
import type { GraphRel } from "./model";
import type Node from "./node";
import { graphTheme } from "./style";

const HIGHLIGHT_COLOR = 0xffc400;
const ARROW_LENGTH = 8;
const ARROW_WIDTH = 6;
/** Space left free around a label inside the line. */
const LABEL_PADDING = 4;
const CURVE_STEPS = 24;
const NODE_GAP = 3;
const LOOP_SIZE = 46;
const HIT_WIDTH = 7;

type Pt = { x: number; y: number };

const lerp = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function quadPoint(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  return lerp(lerp(p0, c, t), lerp(c, p1, t), t);
}

function unit(from: Pt, to: Pt): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** How a relationship's line is painted; equal styles are drawn together. */
export type EdgeStyle = { color: number; width: number; alpha: number };

/**
 * One relationship on screen: a straight or curved line with an arrow and the
 * type as label. `bend` curves the line sideways (used when two nodes have
 * several relationships between them); a self relationship is drawn as a loop.
 *
 * The edge works out its shape, label and click area; the line and arrow are
 * painted by the graph into one shared Graphics (see `traceLine`), because
 * thousands of separate Graphics are far too slow to redraw every frame.
 */
class Edge extends Container {
  readonly id: string;
  model: GraphRel;
  startNode: Node;
  endNode: Node;
  bend = 0;
  /** Direction of a self loop, in radians (set by the graph). */
  loopAngle = -Math.PI / 2;
  /** Follows the canvas theme (light or dark). */
  get color() {
    return graphTheme.edge;
  }
  thickness = 1.25;
  /** Set by the graph: false when zoomed out too far to read labels. */
  labelsEnabled = true;
  label: string;

  /** Called when the line has to be painted again (set by the graph). */
  onChanged?: () => void;

  /** The line as polylines of x, y pairs; gaps leave room for the label. */
  #strokes: number[][] = [];
  /** A self loop's curve: start, two control points, end. */
  #loop: number[] | null = null;
  /** Arrow head: tip and the two back corners. */
  #arrow: number[] = [];
  #text: Text;
  #highlighted = false;
  #selected = false;

  constructor(model: GraphRel, startNode: Node, endNode: Node) {
    super();
    this.id = model.id;
    this.model = model;
    this.startNode = startNode;
    this.endNode = endNode;
    this.label = model.type;

    this.#text = new Text({
      text: model.type,
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 9,
        fontWeight: "500",
        letterSpacing: 0.3,
        fill: graphTheme.edgeLabel,
      },
      resolution: window.devicePixelRatio || 1,
    });
    this.#text.anchor.set(0.5, 0.5);

    this.addChild(this.#text);
    this.eventMode = "static";
    this.cursor = "pointer";
  }

  setModel(model: GraphRel) {
    this.model = model;
  }

  setHighlight(state: boolean) {
    if (state === this.#highlighted) return;
    this.#highlighted = state;
    this.onChanged?.();
  }

  setSelected(state: boolean) {
    if (state === this.#selected) return;
    this.#selected = state;
    this.onChanged?.();
  }

  isHighlighted() {
    return this.#highlighted;
  }

  setTextResolution(resolution: number) {
    this.#text.resolution = resolution;
  }

  /** Re-reads the canvas theme for the label; call draw() afterwards. */
  applyTheme() {
    this.#text.style.fill = graphTheme.edgeLabel;
  }

  /** The paint for the line; `alpha` follows the hover and selection focus. */
  get style(): EdgeStyle {
    return {
      color: this.#highlighted || this.#selected ? HIGHLIGHT_COLOR : this.color,
      width: this.#selected ? this.thickness * 2 : this.thickness,
      alpha: this.alpha,
    };
  }

  /** True when the line should lie on top of the others. */
  get emphasized() {
    return this.#highlighted || this.#selected;
  }

  /** Adds the line to `g`'s current path; the caller strokes it. */
  traceLine(g: Graphics) {
    if (this.#loop) {
      const [x0, y0, x1, y1, x2, y2, x3, y3] = this.#loop;
      g.moveTo(x0, y0).bezierCurveTo(x1, y1, x2, y2, x3, y3);
      return;
    }
    for (const stroke of this.#strokes) {
      g.moveTo(stroke[0], stroke[1]);
      for (let k = 2; k < stroke.length; k += 2) {
        g.lineTo(stroke[k], stroke[k + 1]);
      }
    }
  }

  /** Adds the arrow head to `g`'s current path; the caller fills it. */
  traceArrow(g: Graphics) {
    const a = this.#arrow;
    if (a.length === 0) return;
    g.moveTo(a[0], a[1]).lineTo(a[2], a[3]).lineTo(a[4], a[5]).closePath();
  }

  /**
   * Skips drawing the label when its middle is outside `view` (null: draw
   * it). Labels are short, so the margin the graph adds covers the rest.
   */
  cullLabel(
    view: { left: number; top: number; right: number; bottom: number } | null
  ) {
    const { x, y } = this.#text.position;
    this.#text.culled =
      view !== null &&
      (x < view.left || x > view.right || y < view.top || y > view.bottom);
  }

  /** Works out the shape from the node positions; call when they moved. */
  draw() {
    this.#strokes = [];
    this.#loop = null;
    this.onChanged?.();

    if (this.startNode === this.endNode) {
      this.#drawLoop();
      return;
    }

    const s = this.startNode.position;
    const e = this.endNode.position;
    const dir = unit(s, e);
    const normal = { x: -dir.y, y: dir.x };
    const mid = lerp(s, e, 0.5);
    // A quadratic curve through `bend` px at its middle needs its control
    // point twice as far out.
    const c = {
      x: mid.x + normal.x * this.bend * 2,
      y: mid.y + normal.y * this.bend * 2,
    };

    const startDir = unit(s, c);
    const endDir = unit(c, e);
    const p0 = {
      x: s.x + startDir.x * (this.startNode.radius + NODE_GAP),
      y: s.y + startDir.y * (this.startNode.radius + NODE_GAP),
    };
    const tip = {
      x: e.x - endDir.x * (this.endNode.radius + NODE_GAP),
      y: e.y - endDir.y * (this.endNode.radius + NODE_GAP),
    };
    const p1 = {
      x: tip.x - endDir.x * ARROW_LENGTH,
      y: tip.y - endDir.y * ARROW_LENGTH,
    };

    // The line as a polyline, so it can be measured and left open where the
    // label sits. A straight line needs only its two ends: with thousands
    // of relationships redrawn every frame, the points are what costs.
    const curved = this.bend !== 0;
    const points: Pt[] = [];
    if (curved) {
      for (let k = 0; k <= CURVE_STEPS; k++) {
        points.push(quadPoint(p0, c, p1, k / CURVE_STEPS));
      }
    } else {
      points.push(p0, p1);
    }
    const lengths = [0];
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1];
      const b = points[k];
      lengths.push(lengths[k - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    const total = lengths[lengths.length - 1];
    const at = (distance: number): Pt => {
      const d = Math.max(0, Math.min(total, distance));
      let k = 1;
      while (k < lengths.length - 1 && lengths[k] < d) k++;
      const span = lengths[k] - lengths[k - 1] || 1;
      return lerp(points[k - 1], points[k], (d - lengths[k - 1]) / span);
    };

    // Like Neo4j Browser: a label that does not fit on its line is hidden
    // instead of being drawn across nodes and other relationships.
    const labelWidth = this.#text.width + LABEL_PADDING * 2;
    const showLabel = this.labelsEnabled && labelWidth + 12 < total;
    this.#text.visible = showLabel;

    const gapFrom = showLabel ? (total - labelWidth) / 2 : total;
    const gapTo = showLabel ? (total + labelWidth) / 2 : total;
    const before = [p0.x, p0.y];
    for (let k = 1; k < points.length && lengths[k] < gapFrom; k++) {
      before.push(points[k].x, points[k].y);
    }
    const beforeGap = at(gapFrom);
    before.push(beforeGap.x, beforeGap.y);
    this.#strokes.push(before);
    if (showLabel) {
      const afterGap = at(gapTo);
      const after = [afterGap.x, afterGap.y];
      for (let k = 1; k < points.length; k++) {
        if (lengths[k] > gapTo) after.push(points[k].x, points[k].y);
      }
      this.#strokes.push(after);
    }
    this.#setArrow(tip, endDir);

    const labelPos = at(total / 2);
    const tangent = unit(at(total / 2 - 1), at(total / 2 + 1));
    let angle = Math.atan2(tangent.y, tangent.x);
    if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
    this.#text.position.set(labelPos.x, labelPos.y);
    this.#text.rotation = angle;

    this.hitArea = this.#hitPolygon(
      curved
        ? Array.from({ length: 9 }, (_, i) => quadPoint(p0, c, tip, i / 8))
        : [p0, tip]
    );
  }

  #setArrow(tip: Pt, dir: Pt) {
    const back = {
      x: tip.x - dir.x * ARROW_LENGTH,
      y: tip.y - dir.y * ARROW_LENGTH,
    };
    const n = { x: -dir.y * (ARROW_WIDTH / 2), y: dir.x * (ARROW_WIDTH / 2) };
    this.#arrow = [
      tip.x,
      tip.y,
      back.x + n.x,
      back.y + n.y,
      back.x - n.x,
      back.y - n.y,
    ];
  }

  #drawLoop() {
    const center = this.startNode.position;
    const r = this.startNode.radius;
    // `loopAngle` points away from the node's other relationships.
    const d = { x: Math.cos(this.loopAngle), y: Math.sin(this.loopAngle) };
    const n = { x: -d.y, y: d.x };
    const at = (along: number, side: number): Pt => ({
      x: center.x + d.x * along + n.x * side,
      y: center.y + d.y * along + n.y * side,
    });
    const spread = Math.PI / 6;
    const leave = this.loopAngle + spread;
    const enter = this.loopAngle - spread;
    const p0 = {
      x: center.x + Math.cos(leave) * r,
      y: center.y + Math.sin(leave) * r,
    };
    const tip = {
      x: center.x + Math.cos(enter) * (r + NODE_GAP),
      y: center.y + Math.sin(enter) * (r + NODE_GAP),
    };
    const c0 = at(r + LOOP_SIZE * 1.4, LOOP_SIZE);
    const c1 = at(r + LOOP_SIZE * 1.4, -LOOP_SIZE);
    const endDir = unit(c1, tip);
    const p1 = {
      x: tip.x - endDir.x * ARROW_LENGTH,
      y: tip.y - endDir.y * ARROW_LENGTH,
    };

    this.#loop = [p0.x, p0.y, c0.x, c0.y, c1.x, c1.y, p1.x, p1.y];
    this.#setArrow(tip, endDir);

    const labelPos = at(r + LOOP_SIZE * 1.05 + 10, 0);
    this.#text.position.set(labelPos.x, labelPos.y);
    let angle = this.loopAngle + Math.PI / 2;
    if (angle > Math.PI / 2 && angle < (3 * Math.PI) / 2) angle -= Math.PI;
    this.#text.rotation = angle;
    this.#text.visible = this.labelsEnabled;
    const far = at(r + LOOP_SIZE * 1.2, LOOP_SIZE * 0.8);
    const farOther = at(r + LOOP_SIZE * 1.2, -LOOP_SIZE * 0.8);
    this.hitArea = new Polygon([
      p0.x,
      p0.y,
      far.x,
      far.y,
      farOther.x,
      farOther.y,
      tip.x,
      tip.y,
    ]);
  }

  /** A band of HIT_WIDTH around the line, so thin lines are easy to click. */
  #hitPolygon(points: Pt[]): Polygon {
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = unit(a, b);
      const p = points[i];
      left.push(p.x - d.y * HIT_WIDTH, p.y + d.x * HIT_WIDTH);
      right.unshift(p.x + d.y * HIT_WIDTH, p.y - d.x * HIT_WIDTH);
    }
    // unshift(x, y) keeps each pair in order, so `right` runs back to front.
    return new Polygon([...left, ...right]);
  }
}

export default Edge;
