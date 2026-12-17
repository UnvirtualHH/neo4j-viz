import { Star } from "lucide";
import { describe, expect, it } from "vitest";
import { iconMarkup } from "./icons";

describe("iconMarkup", () => {
  it("serializes lucide icon data without React-style keys", () => {
    const markup = iconMarkup(Star);
    expect(markup.startsWith("<path ")).toBe(true);
    expect(markup).toContain('d="M11.525');
    expect(markup).not.toContain("key=");
  });

  it("escapes attribute values", () => {
    expect(iconMarkup([["path", { d: 'a"b<c' }]])).toBe(
      '<path d="a&quot;b&lt;c"/>'
    );
  });
});
