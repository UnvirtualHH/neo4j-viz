import { describe, expect, it } from "vitest";
import { radialLayout, treeLayout } from "./layout/static";
import {
  collectGraph,
  drawableRels,
  emptyGraph,
  type GraphData,
  mergeGraph,
} from "./model";
import {
  captionFor,
  colorFor,
  colorForLabel,
  ensureDistinctColors,
  PALETTE,
  textColorFor,
  truncate,
  UNLABELED_COLOR,
  updateLabelStyle,
  wrapCaption,
} from "./style";

const n = (id: string, labels = ["L"], properties = {}) => ({
  elementId: id,
  labels,
  properties,
});
const r = (id: string, start: string, end: string, type = "R") => ({
  elementId: id,
  type,
  startNodeElementId: start,
  endNodeElementId: end,
  properties: {},
});

describe("collectGraph", () => {
  it("merges duplicates by elementId", () => {
    const g = collectGraph([n("a"), [n("a"), n("b")], { x: n("b") }]);
    expect(g.nodes.size).toBe(2);
  });

  it("walks paths including every segment", () => {
    const path = {
      start: n("a"),
      end: n("c"),
      segments: [
        { start: n("a"), relationship: r("ab", "a", "b"), end: n("b") },
        { start: n("b"), relationship: r("bc", "b", "c"), end: n("c") },
      ],
    };
    const g = collectGraph([path]);
    expect([...g.nodes.keys()]).toEqual(["a", "b", "c"]);
    expect([...g.rels.keys()]).toEqual(["ab", "bc"]);
  });

  it("does not descend into Neo4j integers or temporal values", () => {
    const g = collectGraph([
      { low: 1, high: 0 },
      { year: 2020, month: 1 },
    ]);
    expect(g.nodes.size).toBe(0);
  });

  it("copies properties instead of sharing them with the driver", () => {
    const raw = n("a", ["L"], { name: "Ada" });
    const g = collectGraph([raw]);
    g.nodes.get("a")!.properties.name = "Changed";
    expect(raw.properties).toEqual({ name: "Ada" });
  });
});

describe("drawableRels / mergeGraph", () => {
  it("skips relationships without both end nodes", () => {
    const g = collectGraph([n("a"), r("ab", "a", "b")]);
    expect(drawableRels(g)).toEqual([]);
  });

  it("reports only what was new", () => {
    const base = collectGraph([n("a")]);
    const added = mergeGraph(
      base,
      collectGraph([n("a"), n("b"), r("ab", "a", "b")])
    );
    expect([...added.nodes.keys()]).toEqual(["b"]);
    expect(base.nodes.size).toBe(2);
    expect(base.rels.size).toBe(1);
  });
});

function sample(): {
  ids: string[];
  links: { startId: string; endId: string }[];
} {
  // root → a, b; a → c; plus a separate pair x → y and a lonely z
  return {
    ids: ["root", "a", "b", "c", "x", "y", "z"],
    links: [
      { startId: "root", endId: "a" },
      { startId: "root", endId: "b" },
      { startId: "a", endId: "c" },
      { startId: "x", endId: "y" },
      { startId: "c", endId: "c" },
    ],
  };
}

const finite = (positions: Map<string, { x: number; y: number }>) =>
  [...positions.values()].every(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
  );

const noOverlap = (positions: Map<string, { x: number; y: number }>) => {
  const ps = [...positions.values()];
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++)
      if (Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y) < 40) return false;
  return true;
};

describe("treeLayout", () => {
  it("places every node, parents above children", () => {
    const { ids, links } = sample();
    const pos = treeLayout(ids, links);
    expect(pos.size).toBe(ids.length);
    expect(finite(pos)).toBe(true);
    expect(noOverlap(pos)).toBe(true);
    expect(pos.get("root")!.y).toBeLessThan(pos.get("a")!.y);
    expect(pos.get("a")!.y).toBeLessThan(pos.get("c")!.y);
    expect(pos.get("x")!.y).toBeLessThan(pos.get("y")!.y);
  });

  it("copes with cycles", () => {
    const pos = treeLayout(
      ["a", "b"],
      [
        { startId: "a", endId: "b" },
        { startId: "b", endId: "a" },
      ]
    );
    expect(pos.size).toBe(2);
    expect(finite(pos)).toBe(true);
  });
});

describe("radialLayout", () => {
  it("puts the best-connected node in the middle of its rings", () => {
    const { ids, links } = sample();
    const pos = radialLayout(ids, links);
    expect(pos.size).toBe(ids.length);
    expect(finite(pos)).toBe(true);
    expect(noOverlap(pos)).toBe(true);
    const d = (id: string) =>
      Math.hypot(
        pos.get(id)!.x - pos.get("root")!.x,
        pos.get(id)!.y - pos.get("root")!.y
      );
    expect(d("c")).toBeGreaterThan(d("a"));
  });

  it("handles an empty graph", () => {
    expect(radialLayout([], []).size).toBe(0);
  });
});

describe("style", () => {
  it("prefers name/title for captions", () => {
    const g: GraphData = emptyGraph();
    collectGraph([n("a", ["Movie"], { released: 1999, title: "Matrix" })], g);
    expect(captionFor(g.nodes.get("a")!)).toBe("Matrix");
    collectGraph([n("b", ["Thing"], {})], g);
    expect(captionFor(g.nodes.get("b")!)).toBe("Thing");
  });

  it("gives different labels different colors and keeps them stable", () => {
    expect(colorForLabel("TestA")).not.toBe(colorForLabel("TestB"));
    expect(colorForLabel("TestA")).toBe(colorForLabel("TestA"));
  });

  it("runs through the palette, then makes up further colors", () => {
    const colors = Array.from({ length: 30 }, (_, n) => colorFor(n));
    expect(colors.slice(0, PALETTE.length)).toEqual(PALETTE);
    expect(new Set(colors).size).toBe(30);
    expect(colors).not.toContain(UNLABELED_COLOR);
  });

  it("keeps the labels on screen apart, beyond the palette too", () => {
    // More labels than palette colors: on their own, some must repeat.
    const labels = Array.from({ length: 15 }, (_, i) => `Many${i}`);
    for (const label of labels) colorForLabel(label);
    ensureDistinctColors(labels);
    const colors = labels.map((label) => colorForLabel(label));
    expect(new Set(colors).size).toBe(labels.length);
    expect(colors).not.toContain(UNLABELED_COLOR);
    // Nothing left to change on a second pass.
    expect(ensureDistinctColors(labels).size).toBe(0);
  });

  it("leaves a color the user chose and moves the other label", () => {
    const taken = colorForLabel("Auto");
    updateLabelStyle("Chosen", { color: taken });
    const changed = ensureDistinctColors(["Auto", "Chosen"]);
    expect([...changed]).toEqual(["Auto"]);
    expect(colorForLabel("Chosen")).toBe(taken);
    expect(colorForLabel("Auto")).not.toBe(taken);
  });

  it("picks readable text colors and truncates", () => {
    expect(textColorFor(0xffffff)).not.toBe(0xffffff);
    expect(textColorFor(0x000000)).toBe(0xffffff);
    expect(truncate("Nachtzug nach Irgendwo", 9)).toBe("Nachtzug…");
  });
});

describe("wrapCaption", () => {
  it("keeps short captions on one line", () => {
    expect(wrapCaption("Ada", 8)).toBe("Ada");
  });

  it("breaks between words", () => {
    expect(wrapCaption("Ada Brandt", 8)).toBe("Ada\nBrandt");
  });

  it("ends the second line with an ellipsis when it is too long", () => {
    expect(wrapCaption("Die letzte Fahrt nach Norden", 10)).toBe(
      "Die letzte\nFahrt nac…"
    );
  });

  it("cuts a single long word", () => {
    expect(wrapCaption("Kupferstecher", 8)).toBe("Kupfers…");
  });
});
