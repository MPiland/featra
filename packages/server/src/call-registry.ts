/**
 * The calls an MCP connection has in flight that wait on the user (STORY-68's `request_action`, STORY-40's host
 * question): each lives as long as its call. It ends when the agent's host drops the call (`*.cancel` with the call's
 * name), or when the MCP's connection closes (its process died).
 */
import { randomUUID } from "node:crypto";

/** Which call a request is: the MCP's connection it came on, and the call's name there, when it gave one. */
export interface McpCall {
  link: object;
  call?: string;
}

/** The call's name the MCP gave with a request or its cancel, if it gave one that can be. */
export function callName(params: unknown): string | undefined {
  const call = typeof params === "object" && params !== null ? (params as { call?: unknown }).call : undefined;
  return typeof call === "string" && call.length > 0 && call.length <= 100 ? call : undefined;
}

export function createCallRegistry(newId: () => string = randomUUID) {
  /** The calls in flight on each MCP connection, by the call's name there. */
  const inflight = new Map<object, Map<string, AbortController>>();

  return {
    /** Runs `work` with a signal that aborts when the call is cancelled or its connection drops. */
    async track<T>(from: McpCall, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const stop = new AbortController();
      const key = from.call ?? `unnamed-${newId()}`;
      const calls = inflight.get(from.link) ?? new Map<string, AbortController>();
      inflight.set(from.link, calls.set(key, stop));
      try {
        return await work(stop.signal);
      } finally {
        if (calls.get(key) === stop) calls.delete(key);
        if (calls.size === 0 && inflight.get(from.link) === calls) inflight.delete(from.link);
      }
    },
    /** The agent's host dropped the call. Unknown calls are ignored. */
    cancel: ({ link, call }: McpCall): void => {
      if (call !== undefined) inflight.get(link)?.get(call)?.abort();
    },
    /** The MCP's connection closed: every call it has in flight ends. */
    dropped: (link: object): void => {
      const calls = inflight.get(link);
      inflight.delete(link);
      for (const stop of calls?.values() ?? []) stop.abort();
    },
  };
}
