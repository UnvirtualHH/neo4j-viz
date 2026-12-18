/**
 * The graph's handle on the force layout: in a Web Worker where there is
 * one, otherwise (tests, a blocked worker) on the main thread. Both answer
 * the same calls.
 *
 * Each frame the graph calls `poll`: it asks for the next steps and gets
 * the newest positions that have arrived, if any. The worker therefore
 * never runs ahead of what the graph can show, and a slow layout makes
 * the nodes move more slowly instead of making the page stutter.
 */
import {
  ForceCore,
  type ForceFrame,
  type ForceLinkInput,
  type ForceNodeInput,
  type FromWorker,
  type ToWorker,
} from "./force";

export interface ForceEngine {
  setGraph(nodes: ForceNodeInput[], links: ForceLinkInput[]): void;
  heat(alpha: number, atLeast?: boolean): void;
  alphaTarget(target: number): void;
  pin(index: number, x: number, y: number): void;
  /** Asks for `ticks` more steps; returns new positions if there are any. */
  poll(ticks: number): ForceFrame | null;
  /** The layout stopped: answers still on their way are dropped. */
  pause(): void;
  readonly alphaMin: number;
  destroy(): void;
}

/** On the main thread: each poll computes its steps right away. */
export class InlineForceEngine implements ForceEngine {
  #core = new ForceCore();

  setGraph(nodes: ForceNodeInput[], links: ForceLinkInput[]) {
    this.#core.setGraph(nodes, links);
  }
  heat(alpha: number, atLeast = false) {
    this.#core.heat(alpha, atLeast);
  }
  alphaTarget(target: number) {
    this.#core.alphaTarget(target);
  }
  pin(index: number, x: number, y: number) {
    this.#core.pin(index, x, y);
  }
  poll(ticks: number) {
    return this.#core.step(ticks);
  }
  pause() {}
  get alphaMin() {
    return this.#core.alphaMin;
  }
  destroy() {}
}

/** What the engine needs of a Worker; tests pass a fake. */
export type WorkerLike = {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: Event) => void) | null;
};

const ALPHA_MIN = 0.001; // d3's default

export class WorkerForceEngine implements ForceEngine {
  #worker: WorkerLike;
  /** Answers to steps asked for before the last change are dropped. */
  #run = 0;
  #waiting = false;
  #frame: ForceFrame | null = null;
  // Kept to start over on the main thread if the worker fails.
  #graph: { nodes: ForceNodeInput[]; links: ForceLinkInput[] } = {
    nodes: [],
    links: [],
  };
  #target = 0;
  #fallback: InlineForceEngine | null = null;

  constructor(worker: WorkerLike) {
    this.#worker = worker;
    worker.onmessage = ({ data }) => {
      this.#waiting = false;
      if (data.run === this.#run) {
        this.#frame = { positions: data.positions, alpha: data.alpha };
      }
    };
    worker.onerror = (event) => {
      console.warn(
        "Layout worker failed, laying out on the main thread",
        event
      );
      this.#useFallback();
    };
  }

  #send(message: ToWorker) {
    if (this.#fallback) return;
    this.#worker.postMessage(message);
  }

  #useFallback() {
    if (this.#fallback) return;
    const fallback = new InlineForceEngine();
    fallback.setGraph(this.#graph.nodes, this.#graph.links);
    fallback.alphaTarget(this.#target);
    fallback.heat(this.#frame?.alpha ?? 1);
    this.#fallback = fallback;
    this.#worker.terminate();
  }

  setGraph(nodes: ForceNodeInput[], links: ForceLinkInput[]) {
    this.#graph = { nodes, links };
    if (this.#fallback) return this.#fallback.setGraph(nodes, links);
    // Positions from before are in the old order: not usable any more.
    this.pause();
    this.#send({ type: "graph", nodes, links });
  }

  heat(alpha: number, atLeast = false) {
    if (this.#fallback) return this.#fallback.heat(alpha, atLeast);
    this.#send({ type: "heat", alpha, atLeast });
  }

  alphaTarget(target: number) {
    this.#target = target;
    if (this.#fallback) return this.#fallback.alphaTarget(target);
    this.#send({ type: "target", alphaTarget: target });
  }

  pin(index: number, x: number, y: number) {
    if (this.#fallback) return this.#fallback.pin(index, x, y);
    this.#send({ type: "pin", index, x, y });
  }

  poll(ticks: number): ForceFrame | null {
    if (this.#fallback) return this.#fallback.poll(ticks);
    if (!this.#waiting) {
      this.#waiting = true;
      this.#send({ type: "step", ticks, run: this.#run });
    }
    const frame = this.#frame;
    this.#frame = null;
    return frame;
  }

  pause() {
    this.#run++;
    this.#frame = null;
  }

  get alphaMin() {
    return ALPHA_MIN;
  }

  destroy() {
    this.#worker.onmessage = null;
    this.#worker.onerror = null;
    this.#worker.terminate();
  }
}

export function createForceEngine(): ForceEngine {
  if (typeof Worker === "undefined") return new InlineForceEngine();
  try {
    const worker = new Worker(new URL("./forceWorker.ts", import.meta.url), {
      type: "module",
    });
    return new WorkerForceEngine(worker as unknown as WorkerLike);
  } catch {
    return new InlineForceEngine();
  }
}
