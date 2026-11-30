import {
  agentMayOpen,
  BROWSER_AGENT_COPY,
  BROWSER_LIMITS,
  webHost,
  type AgentBrowserState,
  type BrowserCall,
  type BrowserOutcome,
} from "@featra/work-format";
import { assertNever, isRecord } from "@featra/work-format/guards";
import { createAgentPage, type AgentPage } from "./agent-page.ts";
import { consoleEntry } from "./console-entry.ts";
import { within, type Cdp } from "./page-world.ts";

/**
 * The desktop host's half of an agent driving the Browser pane (STORY-40, ADR 0050): the server has decided the agent
 * may call and where it may go; this end finds the pane, acts in its page (agent-page.ts) and answers what happened.
 *
 * - The pane is the one the user sees. A project's agent drives that project's pane; with none open, the window is asked
 *   to open one on the chat's story.
 * - Any input of the user's in the page (a click, a key, a wheel, a touch), or in the pane's address bar, back, forward
 *   and reload, pauses the agent: its calls answer `paused` until the user hands the pane back.
 * - While the agent drives, each main-frame navigation and redirect is checked against the dev server's hosts and the
 *   ones the user allowed, by the URL the page is actually sent to; another is stopped and answered as `blocked`.
 * - A ref is valid only in the document its tree was read from; a read that spans a navigation answers `changed`.
 */

/** The page's events the driver hears. */
export type AgentEvent = "did-navigate" | "console-message" | "input-event" | "will-navigate" | "will-redirect";
/** Each comes with Electron's event first, which a navigation's listener may prevent. */
export type AgentListener = (event: { preventDefault: () => void }, ...args: unknown[]) => void;

/** What the driver needs of a pane's page. */
export interface AgentContents {
  getURL: () => string;
  getTitle: () => string;
  loadURL: (url: string) => Promise<void>;
  isDestroyed: () => boolean;
  on: (event: AgentEvent, listener: AgentListener) => unknown;
  debugger: Cdp;
}

export interface AgentPane {
  key: string;
  dir: string;
  contents: AgentContents;
  /** Tells the window how the pane's agent is doing. */
  agent: (state: AgentBrowserState) => void;
}

export interface AgentRequest {
  dir: string;
  story: string | null;
  call: BrowserCall;
  allowed: string[];
}

export interface AgentBrowserDeps {
  panes: () => AgentPane[];
  /** Asks the window to open the pane on project `dir`'s story `id`. */
  request: (target: { dir: string; id: string }) => void;
  /** Calls `listener` with each pane that opens; returns the unsubscribe. */
  onOpen: (listener: (pane: AgentPane) => void) => () => void;
  /** How long a pane asked for has to open. */
  openMs?: number;
  /** How long an open waits for the page to load. */
  loadMs?: number;
}

/** User input in the page that pauses the agent: a press, a key, a wheel or a touch. Moving the mouse doesn't. */
const PAUSING = new Set([
  "mouseDown",
  "mouseWheel",
  "rawKeyDown",
  "keyDown",
  "char",
  "touchStart",
  "gestureScrollBegin",
]);

interface Session {
  state: AgentBrowserState;
  /** The agent is acting: the input events are its own. */
  acting: boolean;
  /** The document the page has loaded, counted on each navigation. */
  generation: number;
  /** The refs the last tree read gave, and the document it was read from. */
  refs: Set<string>;
  treeGeneration: number;
  console: string[];
  allowed: string[];
  /** A host the page was stopped from going to since the agent last heard. */
  blocked: string | null;
  page: AgentPage;
  queue: Promise<unknown>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const failed = (text: string): BrowserOutcome => ({ kind: "failed", message: text });

/** A navigation's URL and frame, as Electron gives them: details on the event (Electron 25 on), or the older arguments. */
function navigationOf(args: unknown[]): { url: string; mainFrame: boolean } {
  const [event, oldUrl, , oldMain] = args;
  const e = isRecord(event) ? event : {};
  const url = typeof e.url === "string" ? e.url : typeof oldUrl === "string" ? oldUrl : "";
  const main = typeof e.isMainFrame === "boolean" ? e.isMainFrame : oldMain !== false;
  return { url, mainFrame: main };
}

export function createAgentBrowser({ panes, request, onOpen, openMs = 10_000, loadMs = 15_000 }: AgentBrowserDeps) {
  const sessions = new WeakMap<AgentPane, Session>();

  const set = (pane: AgentPane, s: Session, state: AgentBrowserState) => {
    if (s.state === state) return;
    s.state = state;
    pane.agent(state);
  };

  function sessionOf(pane: AgentPane): Session {
    const known = sessions.get(pane);
    if (known) return known;
    const { contents } = pane;
    const s: Session = {
      state: "off",
      acting: false,
      generation: 0,
      refs: new Set(),
      treeGeneration: -1,
      console: [],
      allowed: [],
      blocked: null,
      page: createAgentPage(contents.debugger),
      queue: Promise.resolve(),
    };
    sessions.set(pane, s);
    contents.on("did-navigate", () => {
      s.generation++;
      s.console = [];
    });
    contents.on("console-message", (...args: unknown[]) => {
      const entry = consoleEntry(args, 1000);
      if (entry) s.console = [...s.console, `[${entry.level}] ${entry.text}`].slice(-BROWSER_LIMITS.console);
    });
    contents.on("input-event", (_e: unknown, input: unknown) => {
      const type = isRecord(input) ? input.type : null;
      if (s.state === "driving" && !s.acting && typeof type === "string" && PAUSING.has(type)) set(pane, s, "paused");
    });
    const guard: AgentListener = (event, ...args) => {
      const { url, mainFrame } = navigationOf([event, ...args]);
      if (s.state !== "driving" || !mainFrame || agentMayOpen(url, s.allowed)) return;
      event.preventDefault();
      s.blocked = webHost(url) ?? s.blocked;
    };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    return s;
  }

  /** The pane `dir`'s agent drives: the open one, or one the window opens on `story`. */
  async function find(dir: string, story: string | null): Promise<AgentPane | BrowserOutcome> {
    const open = panes();
    const here = open.find((p) => p.dir === dir && !p.contents.isDestroyed());
    if (here) return here;
    if (open.length > 0) return failed(BROWSER_AGENT_COPY.otherProject);
    if (!story) return failed(BROWSER_AGENT_COPY.noPane);
    let off: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const opened = new Promise<AgentPane | null>((resolve) => {
      off = onOpen((p) => p.dir === dir && resolve(p));
      timer = setTimeout(() => resolve(null), openMs);
    });
    request({ dir, id: story });
    const pane = await opened.finally(() => {
      off?.();
      clearTimeout(timer);
    });
    return pane ?? failed(BROWSER_AGENT_COPY.noPane);
  }

  const takeBlocked = (s: Session) => {
    const host = s.blocked;
    s.blocked = null;
    return host;
  };

  async function act(pane: AgentPane, s: Session, call: BrowserCall): Promise<BrowserOutcome> {
    const { contents } = pane;
    const here = () => contents.getURL();
    switch (call.action) {
      case "open": {
        if (!agentMayOpen(call.url, s.allowed)) return failed(BROWSER_AGENT_COPY.badUrl);
        s.blocked = null;
        const error = await within(contents.loadURL(call.url), loadMs).then(
          () => null,
          (err: unknown) => message(err),
        );
        const blocked = takeBlocked(s);
        if (blocked) return { kind: "blocked", host: blocked };
        return error && !/ERR_ABORTED/.test(error)
          ? failed(`The page didn't load: ${error}`)
          : { kind: "done", url: here() };
      }
      case "read": {
        const [generation, url] = [s.generation, here()];
        const read = call.view === "tree" ? await s.page.tree() : { content: await s.page.text(), refs: null };
        if (s.generation !== generation || here() !== url) return failed(BROWSER_AGENT_COPY.changed);
        if (read.refs) [s.refs, s.treeGeneration] = [read.refs, generation];
        return { kind: "page", url, title: contents.getTitle(), content: read.content };
      }
      case "click":
      case "type": {
        const { target } = call;
        if ("ref" in target && (s.treeGeneration !== s.generation || !s.refs.has(target.ref)))
          return failed(BROWSER_AGENT_COPY.staleRef);
        const acted = await (
          call.action === "click" ? s.page.click(target) : s.page.type(target, call.text, call.submit)
        ).catch(() => false);
        if (!acted) return failed(BROWSER_AGENT_COPY.noElement);
        const blocked = takeBlocked(s);
        return blocked ? { kind: "done", url: here(), blocked } : { kind: "done", url: here() };
      }
      case "screenshot":
        return { kind: "image", url: here(), data: await s.page.screenshot() };
      case "console":
        return { kind: "page", url: here(), title: contents.getTitle(), content: s.console.join("\n") };
      default:
        return assertNever(call);
    }
  }

  return {
    /** Carries out one call; the outcome says what happened, or why nothing did. */
    async drive({ dir, story, call, allowed }: AgentRequest): Promise<BrowserOutcome> {
      const pane = await find(dir, story);
      if (!("contents" in pane)) return pane;
      const s = sessionOf(pane);
      // One call at a time per pane, in the order asked.
      const turn = s.queue.then(async () => {
        if (s.state === "paused") return { kind: "paused" } as const;
        s.allowed = allowed;
        set(pane, s, "driving");
        s.acting = true;
        try {
          return await act(pane, s, call);
        } catch (err) {
          return failed(message(err));
        } finally {
          s.acting = false;
        }
      });
      s.queue = turn.catch(() => {});
      return turn;
    },
    /** The user took the pane (its address bar, back, forward or reload): the agent pauses. */
    took(pane: AgentPane) {
      const s = sessions.get(pane);
      if (s?.state === "driving") set(pane, s, "paused");
    },
    /** The user handed the pane back: the agent may drive again. */
    handBack(pane: AgentPane) {
      const s = sessions.get(pane);
      if (s?.state === "paused") set(pane, s, "driving");
    },
  };
}

export type AgentBrowser = ReturnType<typeof createAgentBrowser>;
