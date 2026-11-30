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
import { createAgentPage, PausedError, type AgentPage } from "./agent-page.ts";
import { consoleEntry } from "./console-entry.ts";
import { within } from "./page-world.ts";
import {
  blank,
  navigationOf,
  PAUSING,
  type AgentBrowserDeps,
  type AgentListener,
  type AgentPane,
  type AgentRequest,
} from "./agent-pane.ts";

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

export type {
  AgentBrowserDeps,
  AgentContents,
  AgentEvent,
  AgentListener,
  AgentPane,
  AgentRequest,
} from "./agent-pane.ts";

interface Session {
  state: AgentBrowserState;
  /** The agent's own input is being sent: the input events are its own. */
  acting: boolean;
  /** The document the page has loaded, counted on each navigation. */
  generation: number;
  /** The refs the last tree read gave, and the document it was read from. */
  refs: Set<string>;
  treeGeneration: number;
  console: string[];
  /** The hosts the user allowed for the call under way; none between calls. */
  allowed: string[];
  own: string[];
  /** A host the page was stopped from going to since the agent last heard. */
  blocked: string | null;
  page: AgentPage;
  queue: Promise<unknown>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const failed = (text: string): BrowserOutcome => ({ kind: "failed", message: text });

export function createAgentBrowser(deps: AgentBrowserDeps) {
  const { panes, request, onOpen, openMs = 10_000, loadMs = 15_000, actMs } = deps;
  const sessions = new WeakMap<AgentPane, Session>();
  /** The panes still open: a closed one isn't driven. */
  const live = () => panes().filter((p) => !p.contents.isDestroyed());

  const set = (pane: AgentPane, s: Session, state: AgentBrowserState) => {
    if (s.state === state) return;
    s.state = state;
    pane.agent(state);
  };
  /** Whether the agent may be on `url` now: the project's dev server, or a host allowed for this call. */
  const mayGo = (s: Session, url: string) => agentMayOpen(url, s.allowed, s.own);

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
      own: [],
      blocked: null,
      page: createAgentPage(
        contents.debugger,
        {
          generation: () => s.generation,
          paused: () => s.state === "paused",
          acting: (on) => void (s.acting = on),
        },
        actMs,
      ),
      queue: Promise.resolve(),
    };
    sessions.set(pane, s);
    contents.on("did-navigate", (_e, url: unknown) => {
      s.generation++;
      s.console = [];
      // The backstop: a page that got somewhere no guard heard (history, the back-forward cache, a service worker).
      if (s.state === "driving" && typeof url === "string" && !mayGo(s, url)) s.blocked = webHost(url) ?? s.blocked;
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
      if (s.state !== "driving" || !mainFrame || mayGo(s, url)) return;
      event.preventDefault();
      s.blocked = webHost(url) ?? s.blocked;
    };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    // Every main-frame navigation starts here, the ones that skip will-navigate too: one not allowed is stopped.
    contents.on("did-start-navigation", (event, ...args) => {
      const { url, mainFrame } = navigationOf([event, ...args]);
      if (s.state !== "driving" || !mainFrame || mayGo(s, url)) return;
      contents.stop();
      s.blocked = webHost(url) ?? s.blocked;
    });
    return s;
  }

  /** The pane `dir`'s agent drives: the open one, or one the window opens on `story`. */
  async function find(dir: string, story: string | null): Promise<AgentPane | BrowserOutcome> {
    const here = live().find((p) => p.dir === dir);
    if (here) return here;
    // Another project's pane is no answer: this project's window may still open its own.
    const none = () => failed(live().length > 0 ? BROWSER_AGENT_COPY.otherProject : BROWSER_AGENT_COPY.noPane);
    if (!story) return none();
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
    return pane ?? none();
  }

  const takeBlocked = (s: Session) => {
    const host = s.blocked;
    s.blocked = null;
    return host;
  };

  /** Why the agent can't act on the page the pane shows now, or null when it may. */
  function shown(pane: AgentPane, s: Session): BrowserOutcome | null {
    const url = pane.contents.getURL();
    if (blank(url) || mayGo(s, url)) return null;
    const host = webHost(url);
    return host ? { kind: "blocked", host } : failed(BROWSER_AGENT_COPY.notWeb);
  }

  async function act(pane: AgentPane, s: Session, call: BrowserCall): Promise<BrowserOutcome> {
    const { contents } = pane;
    const here = () => contents.getURL();
    switch (call.action) {
      case "open": {
        if (!mayGo(s, call.url)) return failed(BROWSER_AGENT_COPY.badUrl);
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
        ).catch((err: unknown) => (err instanceof PausedError ? Promise.reject(err) : false));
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

  async function turn(pane: AgentPane, s: Session, { call, allowed, own }: AgentRequest): Promise<BrowserOutcome> {
    if (s.state === "paused") return { kind: "paused" };
    [s.allowed, s.own] = [allowed, own];
    try {
      // The page the pane shows may be one the agent was never let open: the user's, or one no guard heard.
      const refused = call.action === "open" ? null : shown(pane, s);
      if (refused) return refused;
      set(pane, s, "driving");
      return await act(pane, s, call);
    } catch (err) {
      return err instanceof PausedError ? { kind: "paused" } : failed(message(err));
    } finally {
      // Allow once is for this call alone.
      s.allowed = [];
    }
  }

  return {
    /** Carries out one call; the outcome says what happened, or why nothing did. */
    async drive(asked: AgentRequest): Promise<BrowserOutcome> {
      const pane = await find(asked.dir, asked.story);
      if (!("contents" in pane)) return pane;
      const s = sessionOf(pane);
      // One call at a time per pane, in the order asked.
      const next = s.queue.then(() => turn(pane, s, asked));
      s.queue = next.catch(() => {});
      return next;
    },
    /**
     * Whether the pane may go where its page opens a window to (a link with target=_blank, `window.open`), which it
     * does itself: while the agent drives, only where the agent may go; the host is then answered as blocked.
     */
    popup(pane: AgentPane, url: string): boolean {
      const s = sessions.get(pane);
      if (s?.state !== "driving" || mayGo(s, url)) return true;
      s.blocked = webHost(url) ?? s.blocked;
      return false;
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
    /** Project `dir`'s browser tools were switched off: its pane's agent stops. */
    off(dir: string) {
      for (const pane of panes()) {
        const s = sessions.get(pane);
        if (pane.dir === dir && s) set(pane, s, "off");
      }
    },
  };
}

export type AgentBrowser = ReturnType<typeof createAgentBrowser>;
