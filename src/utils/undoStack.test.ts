import { describe, expect, it } from "vitest";
import { createUndoStack } from "./undoStack";

describe("createUndoStack", () => {
  it("returns the newest step first and keeps only the last few", () => {
    const stack = createUndoStack(2);
    const step = (label: string) => ({ label, undo: async () => {} });
    stack.push(step("a"));
    stack.push(step("b"));
    stack.push(step("c"));
    expect(stack.size).toBe(2);
    expect(stack.pop()?.label).toBe("c");
    expect(stack.pop()?.label).toBe("b");
    expect(stack.pop()).toBeUndefined();
  });

  it("follows ids through repeated restores", () => {
    const stack = createUndoStack();
    stack.rename("n1", "n2");
    stack.rename("n2", "n3");
    expect(stack.resolve("n1")).toBe("n3");
    expect(stack.resolve("n2")).toBe("n3");
    expect(stack.resolve("other")).toBe("other");
  });

  it("does not loop on a cycle", () => {
    const stack = createUndoStack();
    stack.rename("a", "b");
    stack.rename("b", "a");
    expect(["a", "b"]).toContain(stack.resolve("a"));
  });
});
