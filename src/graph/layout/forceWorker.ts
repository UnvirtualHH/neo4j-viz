/// <reference lib="webworker" />
/**
 * Runs the force layout off the main thread: the graph stays responsive
 * (panning, zooming, hovering) while large layouts are computed.
 */
import { ForceCore, handleMessage, type ToWorker } from "./force";

const core = new ForceCore();

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const reply = handleMessage(core, event.data);
  if (reply) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(reply, [
      reply.positions.buffer,
    ]);
  }
};
