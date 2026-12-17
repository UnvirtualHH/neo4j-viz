import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { darkenColor } from "./color";
import debounce from "./debounce";
import { loadCypherSupport } from "./editor/cypherSupport";
import { escapeHtml, highlightCypher } from "./editor/highlight";
import { getMidPoint, getOffsetPoint, getUnitVector } from "./vector";

describe("vector", () => {
  it("computes unit vector and distance", () => {
    const v = getUnitVector({ x: 0, y: 0 }, { x: 3, y: 4 });
    expect(v.distance).toBe(5);
    expect(v.ux).toBeCloseTo(0.6);
    expect(v.uy).toBeCloseTo(0.8);
  });

  it("offsets and halves", () => {
    expect(getOffsetPoint({ x: 1, y: 1 }, 1, 0, 2)).toEqual({ x: 3, y: 1 });
    expect(getMidPoint({ x: 0, y: 0 }, { x: 2, y: 4 })).toEqual({
      x: 1,
      y: 2,
    });
  });
});

describe("darkenColor", () => {
  it("darkens each channel and clamps at zero", () => {
    expect(darkenColor(0x808080, 0x10)).toBe(0x707070);
    expect(darkenColor(0x050505, 0x10)).toBe(0x000000);
  });
});

describe("debounce", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("calls once with the last arguments", () => {
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d(2);
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledExactlyOnceWith(2);
  });
});

describe("highlightCypher", () => {
  beforeAll(() => loadCypherSupport());

  it("escapes HTML", () => {
    expect(escapeHtml("<a>&")).toBe("&lt;a&gt;&amp;");
  });

  it("wraps keywords, labels and strings", () => {
    const html = highlightCypher("MATCH (n:Person {name: 'x'}) RETURN n");
    expect(html).toContain('<span class="keyword">MATCH</span>');
    expect(html).toContain('<span class="label">Person</span>');
    expect(html).toContain("<span class=\"string\">'x'</span>");
  });

  it("keeps the text intact and turns newlines into <br>", () => {
    const query = "MATCH (n)\nRETURN n";
    const html = highlightCypher(query);
    expect(html.replace(/<[^>]+>/g, "")).toBe("MATCH (n)RETURN n");
    expect(html).toContain("<br>");
  });

  it("does not let query text inject HTML", () => {
    expect(highlightCypher("RETURN '<img src=x>'")).not.toContain("<img");
  });
});
