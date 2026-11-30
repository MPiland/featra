/**
 * Agents drive the Browser pane (STORY-40, ADR 0050). This end decides, before the desktop host acts:
 *
 * - Whether a chat has the browser tools: its own switch when the user set one, else the project's `browserTools`
 *   setting, else the app default, else off. Off, its MCP lists none of them, so they cost no tokens.
 * - Where the agent may go: the project's own dev servers (the ones Featra runs for it) and hosts the user allowed. Any
 *   other host, another port on this computer included, asks the user first on the question card (and the Inbox): once,
 *   for that call alone, or always for the project. The host checks the page the pane shows before each call, and each
 *   address it is sent to, redirected to or opens a window on, against the same list, and answers `blocked` for one not
 *   on it, which is asked about here in turn.
 * - Switched off, for the chat or in Settings, a chat's calls in flight end at once, the host is told to do no more of
 *   them, and its pane's agent stops. A call the host doesn't answer in time ends too.
 * - The pane's agent bar lasts the turn (STORY-83): once no chat of a project is in a turn that called the tools on its
 *   pane, or has a call of them still in flight (a background subagent's outlives its turn), the host is told the agent
 *   is done.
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
  MAX_HOSTS,
  readHosts,
  webHost,
  type BrowserCall,
  type BrowserOutcome,
  type BrowserReply,
  type HostAnswer,
} from "@featra/work-format";
import { projectKey } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { createCallRegistry, type McpCall } from "./call-registry.ts";
import type { ChatManager } from "./chat-manager.ts";
import {
  NO_PANE_HOST,
  type BrowserDone,
  type BrowserOff,
  type BrowserOn,
  type DriveBrowser,
  type DriveRequest,
} from "./host-browser.ts";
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

/** Keeps `chat`'s project in `chats` as its newest, the oldest dropped past the limit. */
function remember(chats: Map<string, string>, chat: string, dir: string) {
  chats.delete(chat);
  chats.set(chat, dir);
  const [oldest] = chats.keys();
  if (chats.size > MAX_CHATS && oldest !== undefined) chats.delete(oldest);
}

const switchedOff = () => new ApiError(BROWSER_AGENT_COPY.off);
const nothing = () => {};

/** The host's outcome of `asked`, or the call ends as switched off once `signal` aborts, whether or not it answers. */
function driven(asked: DriveRequest, signal: AbortSignal, driveBrowser: DriveBrowser): Promise<BrowserOutcome> {
  if (signal.aborted) return Promise.reject(switchedOff());
  let quit = nothing;
  const ended = new Promise<never>((_, reject) => (quit = () => reject(switchedOff())));
  signal.addEventListener("abort", quit, { once: true });
  const answer = driveBrowser(asked, signal).catch((err: unknown) =>
    Promise.reject(signal.aborted ? switchedOff() : err),
  );
  return Promise.race([answer, ended]).finally(() => signal.removeEventListener("abort", quit));
}

export interface BrowserAgentDeps {
  /** The session manager: its turns' ends (`onTurnEnd`) end the agent bar on their pane (STORY-83). */
  chats: Pick<ChatManager, "info" | "askQuestion" | "onTurnEnd">;
  /** The project's setting in effect: its own `browserTools`, else the app default, else off. */
  projectOn: (dir: string) => Promise<boolean>;
  /** The desktop host that drives the pane; without it every call says so. */
  drive?: DriveBrowser;
  /** Tells the host project `dir`'s browser tools were switched off, so its pane's agent stops. */
  off?: BrowserOff;
  /** Tells the host project `dir`'s browser tools, switched off, are on again, so an off it holds back is dropped. */
  on?: BrowserOn;
  /** Tells the host the turns that drove project `dir`'s pane have ended, so its agent bar clears (STORY-83). */
  done?: BrowserDone;
  /** The hosts of project `dir`'s own dev servers that are running (`webHost`): the agent opens them unasked. */
  own?: (dir: string) => string[];
  dataDir?: string;
  newId?: () => string;
}

export function createBrowserAgent(deps: BrowserAgentDeps) {
  const { chats, projectOn, drive, off, on: onAgain, done, own = () => [], dataDir, newId = randomUUID } = deps;
  const store = dataDir ? createJsonStore(dataDir, "browser-agent.json", normalize) : null;
  let memory: Kept = normalize(undefined);
  const kept = async () => (store ? store.load() : memory);
  const keep = async (next: Kept) => {
    memory = next;
    await store?.save(next);
  };
  const calls = createCallRegistry(newId);
  /** Each chat's calls in flight, which end when its tools are switched off. */
  const running = new Map<string, Set<AbortController>>();
  /** The chats that called the browser tools, with their project: the ones whose pane is told when they go off. */
  const called = new Map<string, string>();
  /** The chats switched off after they called, with their project: the ones whose pane is told when they are on again. */
  const stopped = new Map<string, string>();
  /**
   * The chats that called the tools in the turn they are in, or have a call still in flight, with their project: its
   * pane's bar lasts while any is here.
   */
  const turns = new Map<string, string>();
  const listeners = new Set<(chat: string | null) => void>();
  const changed = (chat: string | null) => {
    for (const listener of listeners) listener(chat);
  };

  async function toolsOn(chat: string): Promise<boolean> {
    const info = chats.info(chat);
    if (!info) return false;
    return (await kept()).chats[chat] ?? (await projectOn(info.dir));
  }

  /** Asks the user about `host`; kept for the project when they always allow it. */
  async function allow(chat: string, dir: string, host: string, signal: AbortSignal): Promise<HostAnswer> {
    const key = projectKey(dir);
    const question = hostQuestion(host, ((await kept()).hosts[key]?.length ?? 0) >= MAX_HOSTS);
    const request = { id: `browser-${newId()}`, name: BROWSER_QUESTION, questions: [question], subject: host };
    const answer = hostAnswer((await chats.askQuestion(chat, request, signal))?.[question.question]);
    // The chat's tools may have been switched off while the user was asked: nothing is kept, and nothing is driven.
    if (signal.aborted || !(await toolsOn(chat))) throw new ApiError(BROWSER_AGENT_COPY.off);
    if (answer === "always") {
      const now = await kept();
      await keep({ ...now, hosts: { ...now.hosts, [key]: readHosts([...(now.hosts[key] ?? []), host]) } });
    }
    return answer;
  }

  async function run(chat: string, call: BrowserCall, signal: AbortSignal): Promise<BrowserReply> {
    const info = chats.info(chat);
    if (!info) throw new ApiError("No such chat.");
    if (!drive) return { text: NO_PANE_HOST };
    // Hosts always allowed stay so on the pane between calls; those allowed once are for this call alone.
    const allowed = [...((await kept()).hosts[projectKey(info.dir)] ?? [])];
    const once: string[] = [];
    const ours = own(info.dir);
    /** Asks about `host`; false when the user said no, else it is added to the hosts it was allowed as. */
    const ask = async (host: string) => {
      const answer = await allow(chat, info.dir, host, signal);
      if (answer !== "no") (answer === "always" ? allowed : once).push(host);
      return answer !== "no";
    };
    if (call.action === "open") {
      const host = webHost(call.url);
      if (host === null) throw new ApiError(BROWSER_AGENT_COPY.badUrl);
      if (!agentMayOpen(call.url, allowed, ours) && !(await ask(host)))
        return { text: BROWSER_AGENT_COPY.notAllowed(host) };
    }
    for (let asks = 0; ; asks++) {
      // Switched off since the call began: the pane isn't touched.
      if (signal.aborted || !(await toolsOn(chat))) throw new ApiError(BROWSER_AGENT_COPY.off);
      const asked = {
        dir: info.dir,
        story: info.storyId ?? null,
        call,
        allowed: [...allowed],
        once: [...once],
        own: ours,
      };
      const outcome = await driven(asked, signal, drive);
      if (outcome.kind !== "blocked") return browserReply(outcome);
      // The pane was redirected to a host not allowed and stayed where it was: ask, and go again if the user allows.
      if (asks >= MAX_ASKS || !(await ask(outcome.host))) return { text: BROWSER_AGENT_COPY.notAllowed(outcome.host) };
    }
  }

  /** `chat`'s tools are off: its calls in flight end, and its project's pane is told, if the chat ever called. */
  function stopChat(chat: string): string | null {
    for (const stop of running.get(chat) ?? []) stop.abort();
    const dir = called.get(chat) ?? null;
    called.delete(chat);
    if (dir !== null) remember(stopped, chat, dir);
    return dir;
  }

  /** `chat`'s tools are on again: its project's pane is told, if it was told they went off. */
  function startChat(chat: string): string | null {
    const dir = stopped.get(chat) ?? null;
    stopped.delete(chat);
    return dir;
  }

  /**
   * `chat` may be done with its project's pane (STORY-83): once its turn is over and none of its calls is in flight, it
   * no longer holds the bar, and the pane is told the agent is done unless another chat of the project still does.
   */
  function release(chat: string) {
    const dir = turns.get(chat);
    if (dir === undefined || chats.info(chat)?.running === true || (running.get(chat)?.size ?? 0) > 0) return;
    turns.delete(chat);
    const key = projectKey(dir);
    if (![...turns.values()].some((other) => projectKey(other) === key)) done?.(dir);
  }

  /**
   * `chat`'s turn ended, or its session did. A switch-off the turn outlived is forgotten: switched on again after it,
   * the pane isn't given back to an agent whose turn is over.
   */
  chats.onTurnEnd((chat) => {
    stopped.delete(chat);
    release(chat);
  });

  return {
    toolsOn,
    /** Switches the browser tools for `chat` alone; the chat's MCP is told to list its tools again. */
    async setChat(chat: string, on: boolean): Promise<boolean> {
      if (!chats.info(chat)) throw new ApiError("No such chat.");
      const now = await kept();
      const { [chat]: _was, ...rest } = now.chats;
      await keep({ ...now, chats: { ...rest, [chat]: on } });
      const dir = on ? startChat(chat) : stopChat(chat);
      if (dir !== null) (on ? onAgain : off)?.(dir);
      changed(chat);
      return on;
    },
    /** One call from `chat`'s agent; refused when its tools are off or the call is malformed. */
    async call(chat: string, params: unknown, from: McpCall): Promise<BrowserReply> {
      if (!(await toolsOn(chat))) throw new ApiError(BROWSER_AGENT_COPY.off);
      const parsed = parseBrowserCall(params);
      if (!parsed.ok) throw new ApiError(parsed.error);
      const stop = new AbortController();
      const dir = chats.info(chat)?.dir;
      if (dir !== undefined) {
        remember(called, chat, dir);
        remember(turns, chat, dir);
      }

      const mine = running.get(chat) ?? new Set<AbortController>();
      running.set(chat, mine.add(stop));
      try {
        return await calls.track(from, (signal) => run(chat, parsed.value, AbortSignal.any([signal, stop.signal])));
      } finally {
        mine.delete(stop);
        if (mine.size === 0 && running.get(chat) === mine) running.delete(chat);
        release(chat);
      }
    },
    cancel: calls.cancel,
    dropped: calls.dropped,
    /** Calls `listener` with a chat whose tools may have changed, or null when any chat's may have (Settings). */
    onChange(listener: (chat: string | null) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /**
     * The app's settings were saved: any chat that follows its project's setting may have changed. One whose tools are
     * now off is stopped as if switched off itself.
     */
    async settingsSaved(): Promise<void> {
      changed(null);
      const [dirsOn, dirsOff] = [new Set<string>(), new Set<string>()];
      for (const [chat, dir] of stopped) {
        if (!chats.info(chat)) stopped.delete(chat);
        else if (await toolsOn(chat)) dirsOn.add(startChat(chat) ?? dir);
      }
      for (const [chat, dir] of called) {
        if (!chats.info(chat)) called.delete(chat);
        else if (!(await toolsOn(chat))) dirsOff.add(stopChat(chat) ?? dir);
      }
      for (const dir of dirsOn) onAgain?.(dir);
      for (const dir of dirsOff) off?.(dir);
    },
  };
}

export type BrowserAgent = ReturnType<typeof createBrowserAgent>;
