/**
 * A real Featra server (its WebSocket, agent bridge and log writer) with a memory disk and a fixed clock, and the real
 * MCP process started over stdio the way an agent's SDK starts it. Only the platform is faked: the disk, the clock and
 * the chat list the server asks about.
 */
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Answers, ChatEvent } from "@featra/work-format";
import {
  createAgentBridge,
  createAllowedProjects,
  createBrowserAgent,
  createLogWriter,
  createServices,
  readBrowserTools,
  startServer,
  type LogFs,
  type ChatManager,
  type DriveBrowser,
  type RunningServer,
} from "@featra/server";

export const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

export const CHAT = "chat-1";
export const DIR = "/work/featra";
export const WINDOW_TOKEN = "window-token-0123456789";

export function memoryDisk(files: Map<string, string> = new Map()): LogFs & { files: Map<string, string> } {
  return {
    files,
    read: (file) => Promise.resolve(files.get(file) ?? null),
    write: (file, text) => {
      files.set(file, text);
      return Promise.resolve();
    },
  };
}

export interface Harness {
  server: RunningServer;
  disk: ReturnType<typeof memoryDisk>;
  events: ChatEvent[];
  /** The project's setting, which Settings can turn off while a chat runs. */
  settings: { enabled: boolean };
  bridge: ReturnType<typeof createAgentBridge>;
  /** The environment the MCP process is given: the server's address and the chat's secret. */
  env: () => Promise<Record<string, string>>;
  /** A client that started the MCP process over stdio. */
  connect: (env?: Record<string, string>) => Promise<Client>;
  close: () => Promise<void>;
}

/**
 * The Browser pane, for the browser tools (STORY-40): the desktop host that drives it (`drive`, the platform), the
 * user's answer to a host question (`answer`), the project's setting (`projectOn`; left out, the real one read from
 * `dataDir`), and the project's dev servers Featra runs (`own`). Without it the bridge has no browser tools.
 */
export interface BrowserHarness {
  drive: DriveBrowser;
  answer?: (question: Parameters<ChatManager["askQuestion"]>[1]) => Promise<Answers | null>;
  projectOn?: boolean;
  dataDir?: string;
  own?: string[];
  /** Told when a project's browser tools are switched off. */
  off?: (dir: string) => void;
  /** Told when a project's browser tools that were switched off are switched on again. */
  on?: (dir: string) => void;
}

/** The project's dev server Featra runs, in the browser tools' tests. */
export const OWN_HOST = "localhost:5173";

/** The one chat the harness knows: its project and session. */
const info = (id: string) => (id === CHAT ? { dir: DIR, session: "Developer chat 1a2b3c4d" } : null);

export async function startHarness(browsing?: BrowserHarness): Promise<Harness> {
  const disk = memoryDisk();
  const events: ChatEvent[] = [];
  let ids = 0;
  const settings = { enabled: true };
  const browser = browsing
    ? createBrowserAgent({
        chats: {
          info,
          askQuestion: (_id, question) => browsing.answer?.(question) ?? Promise.resolve(null),
          onTurnEnd: () => () => {},
        },
        projectOn:
          browsing.projectOn === undefined && browsing.dataDir
            ? readBrowserTools(browsing.dataDir)
            : () => Promise.resolve(browsing.projectOn ?? false),
        drive: browsing.drive,
        own: () => browsing.own ?? [OWN_HOST],
        off: browsing.off,
        on: browsing.on,
        dataDir: browsing.dataDir,
      })
    : undefined;
  const bridge = createAgentBridge({
    browser,
    entry: MAIN,
    enabled: () => Promise.resolve(settings.enabled),
    chats: {
      info,
      report: (_id, event) => void events.push(event),
      retitle: () => {},
    },
    writer: createLogWriter({
      fs: disk,
      now: () => new Date("2026-11-09T12:00:00Z"),
      newId: () => `e${++ids}`,
      platform: "linux",
    }),
  });
  const services = createServices({ allowed: createAllowedProjects(), log: () => {} });
  const server = await startServer({ token: WINDOW_TOKEN, api: services.api, agents: bridge, log: () => {} });
  bridge.setPort(server.port);
  const clients: Client[] = [];

  const env = async () => {
    const spec = await bridge.attach({ id: CHAT, dir: DIR });
    if (!spec) throw new Error("The bridge offered no MCP.");
    return spec.env;
  };
  return {
    server,
    disk,
    events,
    settings,
    bridge,
    env,
    async connect(override) {
      const client = new Client({ name: "agent", version: "0.0.0" });
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [MAIN],
        env: override ?? (await env()),
        stderr: "pipe",
      });
      await client.connect(transport);
      clients.push(client);
      return client;
    },
    async close() {
      await Promise.all(clients.map((c) => c.close()));
      await server.close();
      await services.close();
    },
  };
}
