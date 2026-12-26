import type { IncomingMessage } from "node:http";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import {
  AGENT_PATH,
  errorMessage,
  parseAgentRequest,
  parseRequest,
  SERVER_HOST,
  SERVER_PATH,
  type AgentMethod,
  type AgentPush,
  type ServerMethod,
  type ServerResponse,
} from "@featra/work-format";
import { ApiError, type Api, type Connection } from "./api.ts";
import { failureOf, plainError } from "./plain-error.ts";
import { sameSecret } from "./secret.ts";
import { timed } from "./slow-log.ts";

/** What a page request's answer is called in the host's log when it is slow (BUG-46). */
export const answerName = (method: ServerMethod) => `${method} answer`;

/** The agent socket (ADR 0019): which chat a secret opens, and what a chat's MCP process may ask. */
export interface AgentSockets {
  resolve: (token: string) => string | null;
  /** A request on the connection `link`: an object that stands for that one socket. */
  call: (chat: string, method: AgentMethod, params: unknown, link: object) => Promise<unknown>;
  /** The connection `link` closed: what its calls wait on ends (an MCP process that died asks nothing more). */
  dropped: (link: object) => void;
  /** The connection `link` for `chat` opened: `push` sends its process a frame unasked (STORY-40). */
  connected?: (chat: string, link: object, push: (frame: AgentPush) => void) => void;
}

export interface ServerOptions {
  /** The secret every connection must present (`?token=`): only Featra's own window has it. */
  token: string;
  api: Api;
  /** The narrow socket agents' MCP processes use; without it there is none. */
  agents?: AgentSockets;
  /** Logs a failure in the host's log, never params or tokens. Page connections go to `pageConnected` instead. */
  log: (message: string) => void;
  /** Hears each page connection as it opens: the host logs it, to time a page that connects late (BUG-40). */
  pageConnected?: () => void;
  /** 0 (the default) lets the OS pick a free port. */
  port?: number;
}

export interface RunningServer {
  port: number;
  /** `ws://127.0.0.1:<port>/v1`, without the token. */
  url: string;
  close: () => Promise<void>;
}

const MAX_FRAME_BYTES = 1024 * 1024;

function authorised(req: IncomingMessage, token: string, agents?: AgentSockets): boolean {
  return agentChat(req, agents) !== null || windowConnection(req, token);
}

const urlOf = (req: IncomingMessage) => new URL(req.url ?? "/", `http://${SERVER_HOST}`);

/** Featra's own window: the server's secret, on the window's path. */
function windowConnection(req: IncomingMessage, token: string): boolean {
  const url = urlOf(req);
  return url.pathname === SERVER_PATH && sameSecret(url.searchParams.get("token") ?? "", token);
}

/** The chat an agent's connection belongs to: the secret its MCP process was given, on the agent path. */
function agentChat(req: IncomingMessage, agents?: AgentSockets): string | null {
  const url = urlOf(req);
  return agents && url.pathname === AGENT_PATH ? agents.resolve(url.searchParams.get("token") ?? "") : null;
}

function frameText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.isBuffer(data) ? data.toString("utf8") : new TextDecoder().decode(data);
}

/** The connection a socket's requests act through: its pushes, and the watches that end when it closes. */
interface Link {
  connection: Connection;
  ask: <T>(id: number, work: () => Promise<T>) => Promise<T>;
  closeAll: () => void;
}

function connect(socket: WebSocket): Link {
  const kept = new Map<number, () => void>();
  /** Requests not answered yet. */
  const asking = new Set<number>();
  /** Watches the client ended before their answer: each is stopped as it is kept (BUG-44). */
  const ended = new Set<number>();
  const unwatch = (id: number) => {
    const stop = kept.get(id);
    kept.delete(id);
    if (!stop && asking.has(id)) ended.add(id);
    stop?.();
    return Boolean(stop);
  };
  return {
    /** Runs request `id`; an end that came before it kept a watch is forgotten once it answers, kept or not. */
    async ask(id, work) {
      asking.add(id);
      try {
        return await work();
      } finally {
        asking.delete(id);
        ended.delete(id);
      }
    },
    connection: {
      push(event, watch, data) {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ event, watch, data }));
      },
      keep(id, stop) {
        const stale = kept.get(id);
        kept.delete(id);
        stale?.();
        if (ended.delete(id) || socket.readyState !== socket.OPEN) stop();
        else kept.set(id, stop);
      },
      unwatch,
    },
    closeAll: () => {
      for (const id of kept.keys()) unwatch(id);
      ended.clear();
    },
  };
}

/** Answers request `id` on its socket with what `work` gives, or why it failed, in the words `failed` gives. */
async function respond(socket: WebSocket, id: number, work: () => Promise<unknown>, failed: (err: unknown) => string) {
  let response: ServerResponse;
  try {
    response = { id, ok: true, result: await work() };
  } catch (err) {
    response = { id, ok: false, error: failed(err) };
  }
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(response));
}

/** An agent's request, answered on its socket: the chat is the connection's, and the method one it may call. */
async function answerAgent(
  socket: WebSocket,
  chat: string,
  agent: AgentSockets,
  link: object,
  text: string,
  log: ServerOptions["log"],
) {
  const request = parseAgentRequest(text);
  if ("error" in request) {
    if (request.id !== null) socket.send(JSON.stringify({ id: request.id, ok: false, error: request.error }));
    return;
  }
  await respond(
    socket,
    request.id,
    () => agent.call(chat, request.method, request.params, link),
    (err) => {
      const { message, detail } = plainError(err);
      if (detail) log(`An agent's ${request.method} failed: ${detail}`);
      return message;
    },
  );
}

/**
 * Starts the WebSocket API (ADR 0015) on 127.0.0.1. Each request is answered on the socket it came in on; a watch
 * pushes `{ event, watch, data }` frames on it (ADR 0016) and ends when the socket closes.
 */
export function startServer({
  token,
  api,
  agents,
  log,
  pageConnected,
  port = 0,
}: ServerOptions): Promise<RunningServer> {
  if (!token) return Promise.reject(new Error("The server needs a token."));
  const wss = new WebSocketServer({
    host: SERVER_HOST,
    port,
    maxPayload: MAX_FRAME_BYTES,
    verifyClient: ({ req }: { req: IncomingMessage }) => authorised(req, token, agents),
  });

  const answer = async (socket: WebSocket, { connection, ask }: Link, text: string) => {
    const request = parseRequest(text);
    if ("error" in request) {
      if (request.id !== null) socket.send(JSON.stringify({ id: request.id, ok: false, error: request.error }));
      return; // with no id there is nothing to answer to
    }
    // `parseRequest` let through only a method in SERVER_METHODS, so the log names one of ours, never client text.
    await respond(
      socket,
      request.id,
      () =>
        timed(log, answerName(request.method), () =>
          ask(request.id, () => api(request.method, request.params, request.id, connection)),
        ),
      (err) => {
        if (!(err instanceof ApiError)) log(`${request.method} failed: ${plainError(err).detail ?? errorMessage(err)}`);
        // A refusal the user reads as is, but whose cause only the log should have (git's words behind "Git is busy").
        else if (err.detail) log(`${request.method} refused: ${err.message} (${err.detail})`);
        return failureOf(request.method, request.params, err);
      },
    );
  };

  wss.on("connection", (socket, req) => {
    const chat = agentChat(req, agents);
    if (agents && chat !== null) {
      const link = {};
      socket.on("close", () => agents.dropped(link));
      agents.connected?.(chat, link, (frame) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(frame));
      });
      socket.on("message", (data, isBinary) => {
        if (isBinary) return socket.close(1003, "Text frames only.");
        void answerAgent(socket, chat, agents, link, frameText(data), log);
      });
      socket.on("error", (err) => log(`Socket error: ${err.message}`));
      return;
    }
    pageConnected?.();
    const link = connect(socket);
    socket.on("close", link.closeAll);
    socket.on("message", (data, isBinary) => {
      if (isBinary) return socket.close(1003, "Text frames only.");
      void answer(socket, link, frameText(data));
    });
    socket.on("error", (err) => log(`Socket error: ${err.message}`));
  });

  return new Promise((resolve, reject) => {
    wss.once("error", reject);
    wss.once("listening", () => {
      wss.off("error", reject);
      wss.on("error", (err) => log(`Server error: ${err.message}`));
      const address = wss.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({
        port: bound,
        url: `ws://${SERVER_HOST}:${bound}${SERVER_PATH}`,
        close: () =>
          new Promise<void>((done) => {
            for (const client of wss.clients) client.terminate();
            wss.close(() => done());
          }),
      });
    });
  });
}
