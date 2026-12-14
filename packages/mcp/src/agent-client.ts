import {
  isRecord,
  LOG_FILES,
  parseActionOutcome,
  parseAgentPush,
  parseBrowserReply,
  parseDraftResult,
  parseHandInResult,
  parseResponse,
  type AgentMethod,
  type AgentMethods,
} from "@featra/work-format";
import type { FeatraHost } from "./tools.ts";

/** The part of a WebSocket the client uses, so a test can stand in for the socket. */
export type AgentSocket = Pick<WebSocket, "send" | "close" | "addEventListener">;

export interface AgentClient extends FeatraHost {
  close: () => void;
}

/** A feature call's answer: the feature and what the agent is told. */
function featureAnswer(result: unknown): { feature: string; message: string } {
  if (!isRecord(result) || typeof result.feature !== "string" || typeof result.message !== "string")
    throw new Error("Featra gave an unexpected answer.");
  return { feature: result.feature, message: result.message };
}

/** Waits for the socket to open, or fails when it can't. */
function opened(socket: AgentSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const unreachable = () => reject(new Error("Featra isn't reachable."));
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", unreachable);
    socket.addEventListener("close", unreachable);
  });
}

/**
 * Connects to Featra's agent socket (ADR 0019) and returns the host the tools use. `url` carries the chat's secret as
 * `token`; the server decides which chat that is, so nothing here says.
 */
export async function connectAgent(url: string, token: string, open = defaultSocket): Promise<AgentClient> {
  const socket = open(`${url}?token=${encodeURIComponent(token)}`);
  await opened(socket);

  let next = 1;
  /** How many `request_action` calls this process made: each one's name. */
  let actions = 0;
  /** How many browser calls, likewise. */
  let browses = 0;
  const toolsChanged = new Set<() => void>();
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const failAll = (message: string) => {
    for (const waiter of pending.values()) waiter.reject(new Error(message));
    pending.clear();
  };
  socket.addEventListener("close", () => failAll("Featra went away."));
  socket.addEventListener("error", () => failAll("Featra went away."));
  socket.addEventListener("message", ({ data }) => {
    if (typeof data === "string" && parseAgentPush(data)) {
      for (const listener of toolsChanged) listener();
      return;
    }
    const response = typeof data === "string" ? parseResponse(data) : null;
    if (!response || typeof response.id !== "number") return;
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    if (response.ok) waiter.resolve(response.result);
    else waiter.reject(new Error(response.error));
  });

  function call<M extends AgentMethod>(method: M, params: AgentMethods[M]["params"]): Promise<unknown> {
    const id = next++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  /**
   * A call that waits on the user, under a name of its own, so that when the agent's host drops it (`signal`), what it
   * waits on ends with it (`cancel`).
   */
  async function named<T>(
    name: string,
    cancel: "action.cancel" | "browser.cancel",
    signal: AbortSignal | undefined,
    work: (name: string) => Promise<T>,
  ): Promise<T> {
    const drop = () => void call(cancel, { call: name }).catch(() => {});
    signal?.addEventListener("abort", drop, { once: true });
    try {
      if (signal?.aborted) throw new Error("The call was cancelled.");
      return await work(name);
    } finally {
      signal?.removeEventListener("abort", drop);
    }
  }

  return {
    async log(input) {
      const result = await call("log.append", input);
      const file = isRecord(result) ? Object.values(LOG_FILES).find((f) => f === result.file) : undefined;
      if (!isRecord(result) || typeof result.entry !== "string" || !file) {
        throw new Error("Featra gave an unexpected answer.");
      }
      return { entry: result.entry, file };
    },
    async draft(input) {
      const result = parseDraftResult(await call("cards.draft", input));
      if (!result) throw new Error("Featra gave an unexpected answer.");
      return result;
    },
    async start(feature) {
      const result = await call("feature.start", { feature });
      if (!isRecord(result) || typeof result.branch !== "string") throw new Error("Featra gave an unexpected answer.");
      return { branch: result.branch };
    },
    async spawn(input) {
      const result = await call("story.spawn", input);
      if (!isRecord(result) || typeof result.chat !== "string" || typeof result.queued !== "boolean") {
        throw new Error("Featra gave an unexpected answer.");
      }
      return { chat: result.chat, queued: result.queued };
    },
    async update(input) {
      const result = await call("card.update", input);
      const changes = isRecord(result) && Array.isArray(result.changes) ? result.changes : null;
      if (
        !isRecord(result) ||
        typeof result.card !== "string" ||
        !changes ||
        !changes.every((c) => typeof c === "string")
      ) {
        throw new Error("Featra gave an unexpected answer.");
      }
      return { card: result.card, changes: changes.map(String) };
    },
    async handIn(input) {
      const result = parseHandInResult(await call("knowledge.handIn", input));
      if (!result) throw new Error("Featra gave an unexpected answer.");
      return result;
    },
    async message(input) {
      const result = await call("session.message", input);
      if (!isRecord(result) || typeof result.story !== "string") throw new Error("Featra gave an unexpected answer.");
      return { story: result.story };
    },
    async requestMerge(input) {
      const result = await call("story.requestMerge", input);
      if (!isRecord(result) || typeof result.story !== "string") throw new Error("Featra gave an unexpected answer.");
      return { story: result.story };
    },
    async reportBug(input) {
      const result = await call("bug.report", input);
      if (!isRecord(result) || result.asked !== true) throw new Error("Featra gave an unexpected answer.");
      return { asked: true };
    },
    summarize: async (input) => featureAnswer(await call("feature.summary", input)),
    changesHandled: async (input) => featureAnswer(await call("feature.changesHandled", input)),
    saveScenarios: async (input) => featureAnswer(await call("uat.scenarios", input)),
    routeFailure: async (input) => featureAnswer(await call("uat.routeFailure", input)),
    routeFeedback: async (input) => featureAnswer(await call("uat.routeFeedback", input)),
    markAffected: async (input) => featureAnswer(await call("uat.markAffected", input)),
    requestAction: (input, signal) =>
      named(`action-${++actions}`, "action.cancel", signal, async (name) => {
        const result = parseActionOutcome(await call("action.request", { ...input, call: name }));
        if (!result) throw new Error("Featra gave an unexpected answer.");
        return result;
      }),
    async uatTools() {
      const result = await call("uat.tools", null);
      return isRecord(result) && result.on === true;
    },
    async readOnly() {
      const result = await call("knowledge.readOnly", null);
      return isRecord(result) && result.on === true;
    },
    async browserTools() {
      const result = await call("browser.tools", null);
      return isRecord(result) && result.on === true;
    },
    browse: (input, signal) =>
      named(`browser-${++browses}`, "browser.cancel", signal, async (name) => {
        const result = parseBrowserReply(await call("browser.call", { ...input, call: name }));
        if (!result) throw new Error("Featra gave an unexpected answer.");
        return result;
      }),
    onToolsChanged: (listener) => void toolsChanged.add(listener),
    async propose(input) {
      const result = await call("checks.propose", input);
      const proposed = isRecord(result) && Array.isArray(result.proposed) ? result.proposed.map(String) : null;
      if (!proposed) throw new Error("Featra gave an unexpected answer.");
      return { proposed };
    },
    close: () => socket.close(),
  };
}

const defaultSocket = (url: string): AgentSocket => new WebSocket(url);
