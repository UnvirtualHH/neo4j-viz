import type { GraphNode } from "./model";

/** Distinct, friendly colors for node labels (assigned in order of appearance). */
export const PALETTE = [
  0x4c8eda, 0xf79767, 0x57c7e3, 0x8dcc93, 0xf16667, 0xffc454, 0xda7194,
  0x569480, 0xd9c8ae, 0xc990c0, 0x9b8fdb, 0xa5abb6,
];

export type NodeSize = "s" | "m" | "l";
export const SIZE_RADIUS: Record<NodeSize, number> = { s: 17, m: 24, l: 33 };

export type LabelStyle = {
  color: number;
  size: NodeSize;
  /** Property shown inside the node; null picks one automatically. */
  caption: string | null;
};

/** Caption value that shows the label name itself. */
export const CAPTION_LABEL = "<label>";

const STYLES_KEY = "neo4j-viz-label-styles";
/** Earlier format: only colors. Read once, then replaced. */
const LEGACY_COLORS_KEY = "neo4j-viz-label-colors";

/** Remembered across reloads, so a label keeps its look. */
const labelStyles = new Map<string, LabelStyle>(loadStyles());

function storage(): Storage | undefined {
  return globalThis.localStorage;
}

function loadStyles(): [string, LabelStyle][] {
  try {
    const raw = storage()?.getItem(STYLES_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const legacy = storage()?.getItem(LEGACY_COLORS_KEY);
    if (legacy) {
      const colors = JSON.parse(legacy) as [string, number][];
      return colors.map(([label, color]) => [
        label,
        { color, size: "m", caption: null },
      ]);
    }
  } catch {
    // Broken entry: start fresh.
  }
  return [];
}

function saveStyles() {
  try {
    storage()?.setItem(STYLES_KEY, JSON.stringify([...labelStyles]));
    storage()?.removeItem(LEGACY_COLORS_KEY);
  } catch {
    // Storage full or blocked: styles just won't survive a reload.
  }
}

const DEFAULT_STYLE: LabelStyle = { color: 0xa5abb6, size: "m", caption: null };

export function styleForLabel(label: string | undefined): LabelStyle {
  if (!label) return DEFAULT_STYLE;
  let style = labelStyles.get(label);
  if (!style) {
    style = {
      color: PALETTE[labelStyles.size % PALETTE.length],
      size: "m",
      caption: null,
    };
    labelStyles.set(label, style);
    saveStyles();
  }
  return style;
}

export function updateLabelStyle(label: string, patch: Partial<LabelStyle>) {
  labelStyles.set(label, { ...styleForLabel(label), ...patch });
  saveStyles();
}

export function colorForLabel(label: string | undefined): number {
  return styleForLabel(label).color;
}

export function radiusFor(node: GraphNode): number {
  return SIZE_RADIUS[styleForLabel(node.labels[0]).size];
}

/** Black or white, whichever reads better on the given background. */
export function textColorFor(background: number): number {
  const r = (background >> 16) & 0xff;
  const g = (background >> 8) & 0xff;
  const b = background & 0xff;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 150 ? 0x1f2430 : 0xffffff;
}

/** Properties that usually make a good caption, in order of preference. */
const CAPTION_KEYS = ["name", "title", "caption", "label", "username", "id"];

export function captionFor(node: GraphNode): string {
  const chosen = styleForLabel(node.labels[0]).caption;
  if (chosen === CAPTION_LABEL) return node.labels[0] ?? "";
  if (chosen) {
    const value = node.properties[chosen];
    if (value != null && value !== "") return String(value);
  }
  for (const key of CAPTION_KEYS) {
    const value = node.properties[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  for (const value of Object.values(node.properties)) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return node.labels[0] ?? "";
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Splits a caption into at most two lines of `max` characters, breaking
 * between words where possible ("Ada Brandt" → "Ada\nBrandt"). Whatever does
 * not fit ends with an ellipsis.
 */
export function wrapCaption(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const words = clean.split(" ");
  let first = "";
  while (words.length && `${first} ${words[0]}`.trim().length <= max) {
    first = `${first} ${words.shift()}`.trim();
  }
  // A single word longer than a line: cut it.
  if (!first) return truncate(clean, max);
  return `${first}\n${truncate(words.join(" "), max)}`;
}

/**
 * The canvas renders at least at 2x and lets the browser scale it down
 * (supersampling). On ordinary 1x screens that makes thin lines and small
 * text clearly sharper; on HiDPI screens it changes nothing.
 */
export function renderResolution(): number {
  return Math.max(2, window.devicePixelRatio || 1);
}

/** Colors of the canvas itself, switched by dark mode. */
export type GraphTheme = {
  background: number;
  edge: number;
  edgeLabel: number;
};

export const LIGHT_GRAPH_THEME: GraphTheme = {
  background: 0xf4f5f7,
  edge: 0xa9afba,
  edgeLabel: 0x5b6472,
};

export const DARK_GRAPH_THEME: GraphTheme = {
  background: 0x161b26,
  edge: 0x4e5869,
  edgeLabel: 0x9aa4b4,
};

/** The theme new edges are drawn with; NetworkGraph.setTheme changes it. */
export const graphTheme: GraphTheme = { ...LIGHT_GRAPH_THEME };
