import { describe, expect, it, vi } from "vitest";
import {
  ForceCore,
  type ForceNodeInput,
  type FromWorker,
  handleMessage,
  type ToWorker,
} from "./force";
import {
  InlineForceEngine,
  WorkerForceEngine,
  type WorkerLike,
} from "./forceEngine";

const node = (id: string, x = 0, y = 0): ForceNodeInput => ({
  id,
  x,
  y,
  fx: null,
  fy: null,
  radius: 20,
});

const at = (frame: { positions: Float32Array }, i: number) => ({
  x: frame.positions[2 * i],
  y: frame.positions[2 * i + 1],
});

describe("ForceCore", () => {
  it("spreads linked nodes out and cools down", () => {
    const core = new ForceCore();
    core.setGraph(
      [node("a", 0, 0), node("b", 1, 0), node("c", 0, 1)],
      [
        [0, 1],
        [1, 2],
      ]
    );
    core.heat(1);
    const first = core.step(1);
    expect(first.positions).toHaveLength(6);
    let frame = first;
    for (let i = 0; i < 300; i++) frame = core.step(1);
    expect(frame.alpha).toBeLessThan(core.alphaMin);
    const a = at(frame, 0);
    const b = at(frame, 1);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(100);
  });

  it("keeps pinned nodes where they are", () => {
    const core = new ForceCore();
    core.setGraph(
      [{ ...node("a"), fx: 50, fy: -30 }, node("b", 5, 5)],
      [[0, 1]]
    );
    core.heat(1);
    expect(at(core.step(20), 0)).toEqual({ x: 50, y: -30 });
    core.pin(1, 200, 100);
    expect(at(core.step(5), 1)).toEqual({ x: 200, y: 100 });
  });

  it("keeps the order of the latest node list", () => {
    const core = new ForceCore();
    core.setGraph([node("a", 10, 0), node("b", -10, 0)], []);
    core.setGraph([node("b", -10, 0), node("c", 0, 99), node("a", 10, 0)], []);
    const frame = core.step(0);
    expect(at(frame, 1)).toEqual({ x: 0, y: 99 });
    expect(at(frame, 2)).toEqual({ x: 10, y: 0 });
  });

  it("answers step messages with a frame", () => {
    const core = new ForceCore();
    expect(
      handleMessage(core, { type: "graph", nodes: [node("a")], links: [] })
    ).toBeNull();
    const reply = handleMessage(core, { type: "step", ticks: 1, run: 7 });
    expect(reply?.run).toBe(7);
    expect(reply?.positions).toHaveLength(2);
  });
});

/** A worker that answers when told to, like a real one later. */
function fakeWorker() {
  const core = new ForceCore();
  const pending: FromWorker[] = [];
  const sent: ToWorker[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      sent.push(message);
      const reply = handleMessage(core, message);
      if (reply) pending.push(reply);
    },
    terminate: vi.fn(),
  };
  const deliver = () => {
    for (const data of pending.splice(0)) {
      worker.onmessage?.({ data } as MessageEvent<FromWorker>);
    }
  };
  return { worker, sent, deliver };
}

describe("WorkerForceEngine", () => {
  it("asks for one step at a time and hands over the answer", () => {
    const { worker, sent, deliver } = fakeWorker();
    const engine = new WorkerForceEngine(worker);
    engine.setGraph([node("a"), node("b", 3, 0)], [[0, 1]]);
    engine.heat(1);
    expect(engine.poll(2)).toBeNull();
    expect(engine.poll(2)).toBeNull();
    expect(sent.filter((m) => m.type === "step")).toHaveLength(1);
    deliver();
    expect(engine.poll(2)?.positions).toHaveLength(4);
    expect(sent.filter((m) => m.type === "step")).toHaveLength(2);
  });

  it("drops answers that come after the nodes changed", () => {
    const { worker, deliver } = fakeWorker();
    const engine = new WorkerForceEngine(worker);
    engine.setGraph([node("a")], []);
    engine.poll(1);
    engine.setGraph([node("a"), node("b")], []);
    deliver(); // the answer for one node
    expect(engine.poll(1)).toBeNull();
    deliver();
    expect(engine.poll(1)?.positions).toHaveLength(4);
  });

  it("drops answers after a pause", () => {
    const { worker, deliver } = fakeWorker();
    const engine = new WorkerForceEngine(worker);
    engine.setGraph([node("a")], []);
    engine.poll(1);
    engine.pause();
    deliver();
    expect(engine.poll(1)).toBeNull();
  });

  it("carries on on the main thread when the worker fails", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { worker } = fakeWorker();
    const engine = new WorkerForceEngine(worker);
    engine.setGraph([{ ...node("a"), fx: 7, fy: 8 }, node("b")], [[0, 1]]);
    worker.onerror?.(new Event("error"));
    expect(worker.terminate).toHaveBeenCalled();
    const frame = engine.poll(1);
    expect(frame && at(frame, 0)).toEqual({ x: 7, y: 8 });
    warn.mockRestore();
  });
});

describe("InlineForceEngine", () => {
  it("steps right away", () => {
    const engine = new InlineForceEngine();
    engine.setGraph([node("a"), node("b", 1, 1)], [[0, 1]]);
    engine.heat(1);
    expect(engine.poll(1)?.positions).toHaveLength(4);
  });
});
