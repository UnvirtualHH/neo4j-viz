import { Container, Graphics, Polygon, Text } from "pixi.js";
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

/**
 * One relationship on screen: a straight or curved line with an arrow and the
 * type as label. `bend` curves the line sideways (used when two nodes have
 * several relationships between them); a self relationship is drawn as a loop.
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

  #line = new Graphics();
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

    this.addChild(this.#line, this.#text);
    this.eventMode = "static";
    this.cursor = "pointer";
  }

  setModel(model: GraphRel) {
    this.model = model;
  }

  setHighlight(state: boolean) {
    this.#highlighted = state;
    this.draw();
  }

  setSelected(state: boolean) {
    this.#selected = state;
    this.draw();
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

  draw() {
    const color =
      this.#highlighted || this.#selected ? HIGHLIGHT_COLOR : this.color;
    const width = this.#selected ? this.thickness * 2 : this.thickness;
    this.#line.clear();

    if (this.startNode === this.endNode) {
      this.#drawLoop(color, width);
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

    // The line as a polyline (straight edges are a curve without bend), so
    // it can be measured and left open where the label sits.
    const points: Pt[] = [];
    for (let k = 0; k <= CURVE_STEPS; k++) {
      points.push(quadPoint(p0, c, p1, k / CURVE_STEPS));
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
    this.#line.moveTo(p0.x, p0.y);
    for (let k = 1; k < points.length && lengths[k] < gapFrom; k++) {
      this.#line.lineTo(points[k].x, points[k].y);
    }
    const beforeGap = at(gapFrom);
    this.#line.lineTo(beforeGap.x, beforeGap.y);
    if (showLabel) {
      const afterGap = at(gapTo);
      this.#line.moveTo(afterGap.x, afterGap.y);
      for (let k = 1; k < points.length; k++) {
        if (lengths[k] > gapTo) this.#line.lineTo(points[k].x, points[k].y);
      }
    }
    this.#line.stroke({ color, width, cap: "round", join: "round" });
    this.#drawArrow(tip, endDir, color);

    const labelPos = at(total / 2);
    const tangent = unit(at(total / 2 - 1), at(total / 2 + 1));
    let angle = Math.atan2(tangent.y, tangent.x);
    if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
    this.#text.position.set(labelPos.x, labelPos.y);
    this.#text.rotation = angle;

    this.hitArea = this.#hitPolygon(
      Array.from({ length: 9 }, (_, i) => quadPoint(p0, c, tip, i / 8))
    );
  }

  #drawArrow(tip: Pt, dir: Pt, color: number) {
    const back = {
      x: tip.x - dir.x * ARROW_LENGTH,
      y: tip.y - dir.y * ARROW_LENGTH,
    };
    const n = { x: -dir.y * (ARROW_WIDTH / 2), y: dir.x * (ARROW_WIDTH / 2) };
    this.#line
      .moveTo(tip.x, tip.y)
      .lineTo(back.x + n.x, back.y + n.y)
      .lineTo(back.x - n.x, back.y - n.y)
      .closePath()
      .fill(color);
  }

  #drawLoop(color: number, width: number) {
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

    this.#line
      .moveTo(p0.x, p0.y)
      .bezierCurveTo(c0.x, c0.y, c1.x, c1.y, p1.x, p1.y)
      .stroke({ color, width });
    this.#drawArrow(tip, endDir, color);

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
