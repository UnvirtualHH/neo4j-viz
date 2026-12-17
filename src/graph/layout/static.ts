/**
 * Layouts that compute target positions once (no simulation).
 * Pure functions: ids and relationships in, positions out.
 */

export type Point = { x: number; y: number };
export type LinkRef = { startId: string; endId: string };
export type Positions = Map<string, Point>;

const RING_STEP = 170;
const LEVEL_SPACING = 140;
const SIBLING_SPACING = 90;
const COMPONENT_GAP = 160;

function adjacency(ids: readonly string[], links: readonly LinkRef[]) {
  const known = new Set(ids);
  const out = new Map<string, string[]>();
  const all = new Map<string, string[]>();
  for (const id of ids) {
    out.set(id, []);
    all.set(id, []);
  }
  for (const { startId, endId } of links) {
    if (!known.has(startId) || !known.has(endId) || startId === endId) continue;
    out.get(startId)?.push(endId);
    all.get(startId)?.push(endId);
    all.get(endId)?.push(startId);
  }
  return { out, all };
}

/** Connected components, biggest first. Order inside follows `ids`. */
function components(
  ids: readonly string[],
  all: Map<string, string[]>
): string[][] {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const component: string[] = [];
    const stack = [id];
    seen.add(id);
    while (stack.length) {
      const current = stack.pop() as string;
      component.push(current);
      for (const next of all.get(current) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    result.push(component);
  }
  return result.sort((a, b) => b.length - a.length);
}

function bounds(points: Iterable<Point>) {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY };
}

/** Puts component layouts side by side and centers the whole picture on 0,0. */
function arrangeSideBySide(
  parts: Positions[],
  align: "center" | "top"
): Positions {
  const result: Positions = new Map();
  let cursorX = 0;
  for (const part of parts) {
    const b = bounds(part.values());
    const shiftX = cursorX - b.minX;
    const shiftY = align === "top" ? -b.minY : -(b.minY + b.maxY) / 2;
    for (const [id, p] of part) {
      result.set(id, { x: p.x + shiftX, y: p.y + shiftY });
    }
    cursorX += b.maxX - b.minX + COMPONENT_GAP;
  }
  const all = bounds(result.values());
  const cx = (all.minX + all.maxX) / 2;
  const cy = (all.minY + all.maxY) / 2;
  for (const p of result.values()) {
    p.x -= cx;
    p.y -= cy;
  }
  return result;
}

function byDegree(all: Map<string, string[]>) {
  return (a: string, b: string) =>
    (all.get(b)?.length ?? 0) - (all.get(a)?.length ?? 0);
}

/**
 * Breadth-first spanning tree from `root`. Prefers outgoing edges so that a
 * tree follows the direction of the relationships where it can.
 */
function spanningTree(
  root: string,
  out: Map<string, string[]>,
  all: Map<string, string[]>
) {
  const children = new Map<string, string[]>([[root, []]]);
  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  while (queue.length) {
    const current = queue.shift() as string;
    const neighbours = [
      ...(out.get(current) ?? []),
      ...(all.get(current) ?? []),
    ];
    for (const next of neighbours) {
      if (depth.has(next)) continue;
      depth.set(next, (depth.get(current) ?? 0) + 1);
      children.set(next, []);
      children.get(current)?.push(next);
      queue.push(next);
    }
  }
  return { children, depth };
}

/** Rings around the best-connected node of each component. */
export function radialLayout(
  ids: readonly string[],
  links: readonly LinkRef[]
): Positions {
  const { out, all } = adjacency(ids, links);
  const parts = components(ids, all).map((component) => {
    const root = [...component].sort(byDegree(all))[0];
    const { children, depth } = spanningTree(root, out, all);

    // Each node gets an angular wedge proportional to its number of leaves,
    // so subtrees stay together and do not cross.
    const leaves = new Map<string, number>();
    const countLeaves = (id: string): number => {
      const kids = children.get(id) ?? [];
      const n = kids.length ? kids.reduce((s, k) => s + countLeaves(k), 0) : 1;
      leaves.set(id, n);
      return n;
    };
    countLeaves(root);

    const positions: Positions = new Map([[root, { x: 0, y: 0 }]]);
    const place = (id: string, from: number, to: number) => {
      const kids = children.get(id) ?? [];
      const total = leaves.get(id) ?? 1;
      let start = from;
      for (const kid of kids) {
        const span = ((to - from) * (leaves.get(kid) ?? 1)) / total;
        const angle = start + span / 2;
        const r = (depth.get(kid) ?? 1) * RING_STEP;
        positions.set(kid, { x: r * Math.cos(angle), y: r * Math.sin(angle) });
        place(kid, start, start + span);
        start += span;
      }
    };
    place(root, 0, 2 * Math.PI);
    return positions;
  });
  return arrangeSideBySide(parts, "center");
}

/** Top-down tree. Roots are nodes without incoming relationships. */
export function treeLayout(
  ids: readonly string[],
  links: readonly LinkRef[]
): Positions {
  const { out, all } = adjacency(ids, links);
  const incoming = new Set<string>();
  for (const { startId, endId } of links) {
    if (startId !== endId) incoming.add(endId);
  }

  const parts = components(ids, all).map((component) => {
    const sources = component.filter((id) => !incoming.has(id));
    const root = [...(sources.length ? sources : component)].sort(
      byDegree(out)
    )[0];
    const { children, depth } = spanningTree(root, out, all);

    const positions: Positions = new Map();
    let nextSlot = 0;
    const place = (id: string): number => {
      const kids = children.get(id) ?? [];
      let x: number;
      if (kids.length === 0) {
        x = nextSlot * SIBLING_SPACING;
        nextSlot++;
      } else {
        const xs = kids.map(place);
        x = (xs[0] + xs[xs.length - 1]) / 2;
      }
      positions.set(id, { x, y: (depth.get(id) ?? 0) * LEVEL_SPACING });
      return x;
    };
    place(root);
    return positions;
  });
  return arrangeSideBySide(parts, "top");
}
