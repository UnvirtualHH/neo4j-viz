import { Container, Graphics, Text } from "pixi.js";
import { darkenColor } from "../utils/color";
import type { GraphNode } from "./model";
import {
  captionFor,
  colorForLabel,
  radiusFor,
  SIZE_RADIUS,
  textColorFor,
  wrapCaption,
} from "./style";

export const NODE_RADIUS = SIZE_RADIUS.m;

/**
 * One node on screen. Position fields `x`/`y` and the velocity/fix fields are
 * shared with d3-force, which moves the node during the force layout.
 */
class Node extends Container {
  readonly id: string;
  model: GraphNode;
  radius = NODE_RADIUS;
  color: number;
  label: string;

  // d3-force simulation fields
  vx = 0;
  vy = 0;
  fx: number | null = null;
  fy: number | null = null;
  index?: number;

  #circle = new Graphics();
  #caption: Text;
  #highlighted = false;
  #selected = false;
  #plain = false;

  constructor(model: GraphNode) {
    super();
    this.id = model.id;
    this.model = model;
    this.color = colorForLabel(model.labels[0]);
    this.label = captionFor(model);
    this.radius = radiusFor(model);

    this.#caption = new Text({
      text: "",
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 10,
        fontWeight: "600",
        fill: textColorFor(this.color),
        align: "center",
        lineHeight: 12,
      },
      resolution: window.devicePixelRatio || 1,
    });
    this.#caption.anchor.set(0.5);

    this.addChild(this.#circle, this.#caption);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.#layoutCaption();
    this.redraw();
  }

  /** Replaces the data (after editing) and updates caption and color. */
  setModel(model: GraphNode) {
    this.model = model;
    this.restyle();
  }

  /** Re-reads color, size and caption from the label style. */
  restyle() {
    this.color = colorForLabel(this.model.labels[0]);
    this.label = captionFor(this.model);
    this.radius = radiusFor(this.model);
    this.#caption.style.fill = textColorFor(this.color);
    this.#layoutCaption();
    this.redraw();
  }

  /** Plain look for far-out zoom: no shadow or sheen (see redraw). */
  setPlain(plain: boolean) {
    if (plain === this.#plain) return;
    this.#plain = plain;
    this.redraw();
  }

  // Only redraw on a real change: these run for every node on each click
  // or search, and with thousands of nodes that adds up.
  setHighlight(state: boolean) {
    if (state === this.#highlighted) return;
    this.#highlighted = state;
    this.redraw();
  }

  setSelected(state: boolean) {
    if (state === this.#selected) return;
    this.#selected = state;
    this.redraw();
  }

  isHighlighted() {
    return this.#highlighted;
  }

  /**
   * Text is rendered into a texture at this resolution. It should match
   * the zoom: a texture much sharper than the screen gets shrunk, and that
   * makes the letters look ragged.
   */
  setTextResolution(resolution: number) {
    this.#caption.resolution = resolution;
  }

  setCaptionVisible(visible: boolean) {
    this.#caption.visible = visible;
  }

  redraw() {
    const g = this.#circle;
    g.clear();
    const r = this.radius;
    // Soft drop shadow: a few transparent rings, cheaper than a blur filter.
    if (!this.#plain) {
      for (const [grow, alpha] of [
        [5, 0.05],
        [3, 0.08],
        [1.5, 0.12],
      ] as const) {
        g.circle(0, 1.5, r + grow).fill({ color: 0x000000, alpha });
      }
    }
    if (this.#selected) {
      g.circle(0, 0, r + 7).fill({ color: this.color, alpha: 0.3 });
    }
    g.circle(0, 0, r).fill(this.color);
    // A slightly lighter top half gives the flat circle a little depth.
    if (!this.#plain) {
      g.circle(0, -r * 0.18, r * 0.82).fill({ color: 0xffffff, alpha: 0.07 });
    }
    g.circle(0, 0, r).stroke({
      color: this.#highlighted ? 0xffc400 : darkenColor(this.color, 18),
      width: this.#highlighted ? 3 : 1.5,
      alignment: 1,
    });
  }

  /**
   * Font size and line breaks follow the radius. Kept apart from redraw():
   * changing the text style renders the caption texture again.
   */
  #layoutCaption() {
    // Bigger nodes fit more text: up to two lines.
    const fontSize = this.radius < 20 ? 8.5 : this.radius > 28 ? 11 : 9.5;
    this.#caption.style.fontSize = fontSize;
    this.#caption.style.lineHeight = fontSize * 1.2;
    this.#caption.text = wrapCaption(
      this.label,
      Math.max(4, Math.floor((this.radius * 1.8) / (fontSize * 0.55)))
    );
  }
}

export default Node;
