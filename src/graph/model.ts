/**
 * Plain graph data, independent of Pixi and of the driver's classes.
 * Query results are folded into this shape before anything is drawn.
 */

export type GraphNode = {
  id: string;
  labels: string[];
  properties: Record<string, unknown>;
};

export type GraphRel = {
  id: string;
  type: string;
  startId: string;
  endId: string;
  properties: Record<string, unknown>;
};

export type GraphData = {
  nodes: Map<string, GraphNode>;
  rels: Map<string, GraphRel>;
};

export const emptyGraph = (): GraphData => ({
  nodes: new Map(),
  rels: new Map(),
});

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null;

/** Neo4j Integer, Date, Point etc. carry no graph elements; don't descend into them. */
const isNeo4jValue = (v: Obj) =>
  ("low" in v && "high" in v) ||
  "srid" in v ||
  ("year" in v && "month" in v) ||
  ("hour" in v && "minute" in v) ||
  ("months" in v && "days" in v);

type RawNode = Obj & { elementId: string; labels: string[] };
type RawRel = Obj & {
  elementId: string;
  type: string;
  startNodeElementId: string;
  endNodeElementId: string;
};
type RawPath = Obj & { segments: unknown[]; start: unknown; end: unknown };

export const isNodeLike = (v: unknown): v is RawNode =>
  isObject(v) && typeof v.elementId === "string" && Array.isArray(v.labels);

export const isRelLike = (v: unknown): v is RawRel =>
  isObject(v) &&
  typeof v.elementId === "string" &&
  typeof v.type === "string" &&
  typeof v.startNodeElementId === "string" &&
  typeof v.endNodeElementId === "string";

export const isPathLike = (v: unknown): v is RawPath =>
  isObject(v) && Array.isArray(v.segments) && "start" in v && "end" in v;

function toNode(v: Obj): GraphNode {
  return {
    id: v.elementId as string,
    labels: [...(v.labels as string[])],
    properties: { ...((v.properties as Obj) ?? {}) },
  };
}

function toRel(v: Obj): GraphRel {
  return {
    id: v.elementId as string,
    type: v.type as string,
    startId: v.startNodeElementId as string,
    endId: v.endNodeElementId as string,
    properties: { ...((v.properties as Obj) ?? {}) },
  };
}

/**
 * Collects every node, relationship and path found in the given values,
 * at any depth (lists, maps, paths). Duplicates are merged by elementId.
 */
export function collectGraph(
  values: Iterable<unknown>,
  into: GraphData = emptyGraph()
): GraphData {
  const seen = new Set<unknown>();

  const visit = (v: unknown) => {
    if (!isObject(v) || seen.has(v)) return;
    seen.add(v);

    if (isNodeLike(v)) {
      if (!into.nodes.has(v.elementId as string))
        into.nodes.set(v.elementId as string, toNode(v));
      return;
    }
    if (isRelLike(v)) {
      if (!into.rels.has(v.elementId as string))
        into.rels.set(v.elementId as string, toRel(v));
      return;
    }
    if (isPathLike(v)) {
      visit(v.start);
      for (const segment of v.segments as unknown[]) {
        if (!isObject(segment)) continue;
        visit(segment.start);
        visit(segment.relationship);
        visit(segment.end);
      }
      visit(v.end);
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) visit(item);
      return;
    }
    if (isNeo4jValue(v)) return;
    for (const item of Object.values(v)) visit(item);
  };

  for (const value of values) visit(value);
  return into;
}

/**
 * Relationships whose start or end node is not part of the data cannot be
 * drawn (e.g. `RETURN r`). Returns only the drawable ones.
 */
export function drawableRels(graph: GraphData): GraphRel[] {
  return [...graph.rels.values()].filter(
    (r) => graph.nodes.has(r.startId) && graph.nodes.has(r.endId)
  );
}

/** Adds everything from `extra` to `base` (in place) and returns what was new. */
export function mergeGraph(base: GraphData, extra: GraphData): GraphData {
  const added = emptyGraph();
  for (const [id, node] of extra.nodes) {
    if (!base.nodes.has(id)) {
      base.nodes.set(id, node);
      added.nodes.set(id, node);
    }
  }
  for (const [id, rel] of extra.rels) {
    if (!base.rels.has(id)) {
      base.rels.set(id, rel);
      added.rels.set(id, rel);
    }
  }
  return added;
}

export function countBy<T>(
  items: Iterable<T>,
  keys: (item: T) => string[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    for (const key of keys(item)) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
