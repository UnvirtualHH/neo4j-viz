/**
 * The force layout without anything to draw: plain points, so it runs the
 * same in a Web Worker and on the main thread. Positions go out as one
 * Float32Array (x, y per node) in the order the nodes were given.
 */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";

export type ForceNodeInput = {
  id: string;
  x: number;
  y: number;
  /** Pinned position, as in d3: null when free. */
  fx: number | null;
  fy: number | null;
  radius: number;
};

/** A relationship as two indices into the node list. */
export type ForceLinkInput = [number, number];

export type ForceFrame = {
  /** x, y of every node, in the order of the last `setGraph`. */
  positions: Float32Array;
  alpha: number;
};

type SimNode = SimulationNodeDatum & { id: string; radius: number };
type SimLink = SimulationLinkDatum<SimNode>;

export class ForceCore {
  #sim: Simulation<SimNode, SimLink>;
  #nodes: SimNode[] = [];
  #byId = new Map<string, SimNode>();

  constructor() {
    this.#sim = forceSimulation<SimNode, SimLink>()
      .force("link", forceLink<SimNode, SimLink>().distance(170).strength(0.5))
      .force(
        "charge",
        forceManyBody<SimNode>().strength(-750).distanceMax(1200)
      )
      .force(
        "collide",
        forceCollide<SimNode>((n) => n.radius + 22)
      )
      .force("x", forceX<SimNode>(0).strength(0.03))
      .force("y", forceY<SimNode>(0).strength(0.03))
      .alphaDecay(0.035)
      .stop();
  }

  /**
   * The nodes and relationships to lay out. Positions and pins come from
   * the caller; nodes seen before keep their speed, so a running layout
   * carries on smoothly.
   */
  setGraph(nodes: ForceNodeInput[], links: ForceLinkInput[]) {
    const byId = new Map<string, SimNode>();
    this.#nodes = nodes.map((input) => {
      const node = this.#byId.get(input.id) ?? {
        id: input.id,
        radius: input.radius,
        vx: 0,
        vy: 0,
      };
      node.x = input.x;
      node.y = input.y;
      node.fx = input.fx;
      node.fy = input.fy;
      node.radius = input.radius;
      byId.set(input.id, node);
      return node;
    });
    this.#byId = byId;
    // Also makes the collision force read the radii again.
    this.#sim.nodes(this.#nodes);
    this.#sim
      .force<ReturnType<typeof forceLink<SimNode, SimLink>>>("link")
      ?.links(
        links.map(([source, target]) => ({
          source: this.#nodes[source],
          target: this.#nodes[target],
        }))
      );
  }

  /** Sets the heat; with `atLeast`, only ever raises it. */
  heat(alpha: number, atLeast = false) {
    this.#sim.alpha(atLeast ? Math.max(this.#sim.alpha(), alpha) : alpha);
  }

  alphaTarget(target: number) {
    this.#sim.alphaTarget(target);
  }

  /** Holds a node where the user drags it. */
  pin(index: number, x: number, y: number) {
    const node = this.#nodes[index];
    if (!node) return;
    node.fx = node.x = x;
    node.fy = node.y = y;
  }

  get alphaMin() {
    return this.#sim.alphaMin();
  }

  step(ticks: number): ForceFrame {
    this.#sim.tick(ticks);
    const positions = new Float32Array(this.#nodes.length * 2);
    this.#nodes.forEach((node, i) => {
      positions[2 * i] = node.x ?? 0;
      positions[2 * i + 1] = node.y ?? 0;
    });
    return { positions, alpha: this.#sim.alpha() };
  }
}

// ---------- messages between the graph and the worker ----------

export type ToWorker =
  | {
      type: "graph";
      nodes: ForceNodeInput[];
      links: ForceLinkInput[];
    }
  | { type: "heat"; alpha: number; atLeast: boolean }
  | { type: "target"; alphaTarget: number }
  | { type: "pin"; index: number; x: number; y: number }
  /** `run` comes back with the frame, so answers to old runs can be told apart. */
  | { type: "step"; ticks: number; run: number };

export type FromWorker = {
  type: "frame";
  run: number;
  positions: Float32Array;
  alpha: number;
};

/** What the worker does with a message; also used to test it. */
export function handleMessage(
  core: ForceCore,
  message: ToWorker
): FromWorker | null {
  switch (message.type) {
    case "graph":
      core.setGraph(message.nodes, message.links);
      return null;
    case "heat":
      core.heat(message.alpha, message.atLeast);
      return null;
    case "target":
      core.alphaTarget(message.alphaTarget);
      return null;
    case "pin":
      core.pin(message.index, message.x, message.y);
      return null;
    case "step": {
      const frame = core.step(message.ticks);
      return { type: "frame", run: message.run, ...frame };
    }
  }
}
