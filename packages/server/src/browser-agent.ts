/**
 * Agents drive the Browser pane (STORY-40, ADR 0050). This end decides, before the desktop host acts:
 *
 * - Whether a chat has the browser tools: its own switch when the user set one, else the project's `browserTools`
 *   setting, else the app default, else off. Off, its MCP lists none of them, so they cost no tokens.
 * - Where the agent may go: the project's dev server (`isOwnDevPage`, the one classifier) and hosts the user allowed.
 *   Any other host asks the user first on the question card (and the Inbox): once, or always for the project. The host
 *   checks each address the pane is sent to and redirected to against the same list, and answers `blocked` for one not
 *   on it, which is asked about here in turn.
 *
 * The switches and the allowed hosts are kept in the app's data folder, not the project's config, so a repository
 * can't allow hosts for whoever clones it. No model is asked.
 */
import { randomUUID } from "node:crypto";
import {
  agentMayOpen,
  BROWSER_AGENT_COPY,
  browserReply,
  hostAnswer,
  hostQuestion,
  isRecord,
  parseBrowserCall,
  readHosts,
  webHost,
  type BrowserCall,
  type BrowserReply,
} from "@featra/work-format";
import { projectKey } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { createCallRegistry, type McpCall } from "./call-registry.ts";
import type { ChatManager } from "./chat-manager.ts";
import { NO_PANE_HOST, type DriveBrowser } from "./host-browser.ts";
import { createJsonStore } from "./json-store.ts";

/** The question's row name, as an agent's tool would show. */
export const BROWSER_QUESTION = "browser";
/** How many disallowed redirects one call asks about before it gives up. */
const MAX_ASKS = 3;
const MAX_CHATS = 500;

interface Kept {
  /** Each chat's own switch, when the user set one. */
  chats: Record<string, boolean>;
  /** The hosts each project always allows, by `projectKey`. */
  hosts: Record<string, string[]>;
}

function normalize(raw: unknown): Kept {
  const r = isRecord(raw) ? raw : {};
  const chats = Object.entries(isRecord(r.chats) ? r.chats : {}).filter(
    (e): e is [string, boolean] => typeof e[1] === "boolean",
  );
  const hosts = Object.entries(isRecord(r.hosts) ? r.hosts : {}).map(([k, v]) => [k, readHosts(v)] as const);
  return { chats: Object.fromEntries(chats.slice(-MAX_CHATS)), hosts: Object.fromEntries(hosts) };
}

export interface BrowserAgentDeps {
  chats: Pick<ChatManager, "info" | "askQuestion">;
  /** The project's setting in effect: its own `browserTools`, else the app default, else off. */
  projectOn: (dir: string) => Promise<boolean>;
  /** The desktop host that drives the pane; without it every call says so. */
  drive?: DriveBrowser;
  dataDir?: string;
  newId?: () => string;
}

export function createBrowserAgent({ chats, projectOn, drive, dataDir, newId = randomUUID }: BrowserAgentDeps) {
  const store = dataDir ? createJsonStore(dataDir, "browser-agent.json", normalize) : null;
  let memory: Kept = normalize(undefined);
  const kept = async () => (store ? store.load() : memory);
  const keep = async (next: Kept) => {
    memory = next;
    await store?.save(next);
  };
  const calls = createCallRegistry(newId);
  const listeners = new Set<(chat: string | null) => void>();
  const changed = (chat: string | null) => {
    for (const listener of listeners) listener(chat);
  };

  async function toolsOn(chat: string): Promise<boolean> {
    const info = chats.info(chat);
    if (!info) return false;
    return (await kept()).chats[chat] ?? (await projectOn(info.dir));
  }

  /** Asks the user about `host`; true when they allowed it, kept for the project when always. */
  async function allow(chat: string, dir: string, host: string, signal: AbortSignal): Promise<boolean> {
    const question = hostQuestion(host);
    const request = { id: `browser-${newId()}`, name: BROWSER_QUESTION, questions: [question], subject: host };
    const answer = hostAnswer((await chats.askQuestion(chat, request, signal))?.[question.question]);
    if (answer === "always") {
      const now = await kept();
      const key = projectKey(dir);
      await keep({ ...now, hosts: { ...now.hosts, [key]: readHosts([...(now.hosts[key] ?? []), host]) } });
    }
    return answer !== "no";
  }

  async function run(chat: string, call: BrowserCall, signal: AbortSignal): Promise<BrowserReply> {
    const info = chats.info(chat);
    if (!info) throw new ApiError("No such chat.");
    if (!drive) return { text: NO_PANE_HOST };
    const allowed = [...((await kept()).hosts[projectKey(info.dir)] ?? [])];
    if (call.action === "open") {
      const host = webHost(call.url);
      if (host === null) throw new ApiError(BROWSER_AGENT_COPY.badUrl);
      if (!agentMayOpen(call.url, allowed)) {
        if (!(await allow(chat, info.dir, host, signal))) return { text: BROWSER_AGENT_COPY.notAllowed(host) };
        allowed.push(host);
      }
    }
    for (let asks = 0; ; asks++) {
      const outcome = await drive({ dir: info.dir, story: info.storyId ?? null, call, allowed: [...allowed] });
      if (outcome.kind !== "blocked") return browserReply(outcome);
      // The pane was redirected to a host not allowed and stayed where it was: ask, and go again if the user allows.
      if (asks >= MAX_ASKS || !(await allow(chat, info.dir, outcome.host, signal))) {
        return { text: BROWSER_AGENT_COPY.notAllowed(outcome.host) };
      }
      allowed.push(outcome.host);
    }
  }

  return {
    toolsOn,
    /** Switches the browser tools for `chat` alone; the chat's MCP is told to list its tools again. */
    async setChat(chat: string, on: boolean): Promise<boolean> {
      if (!chats.info(chat)) throw new ApiError("No such chat.");
      const now = await kept();
      const { [chat]: _was, ...rest } = now.chats;
      await keep({ ...now, chats: { ...rest, [chat]: on } });
      changed(chat);
      return on;
    },
    /** One call from `chat`'s agent; refused when its tools are off or the call is malformed. */
    async call(chat: string, params: unknown, from: McpCall): Promise<BrowserReply> {
      if (!(await toolsOn(chat))) throw new ApiError(BROWSER_AGENT_COPY.off);
      const parsed = parseBrowserCall(params);
      if (!parsed.ok) throw new ApiError(parsed.error);
      return calls.track(from, (signal) => run(chat, parsed.value, signal));
    },
    cancel: calls.cancel,
    dropped: calls.dropped,
    /** Calls `listener` with a chat whose tools may have changed, or null when any chat's may have (Settings). */
    onChange(listener: (chat: string | null) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The app's settings were saved: any chat that follows its project's setting may have changed. */
    settingsSaved: () => changed(null),
  };
}

export type BrowserAgent = ReturnType<typeof createBrowserAgent>;
