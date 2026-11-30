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
import { CancelledError, createAgentPage, PausedError, type AgentPage } from "./agent-page.ts";
import { consoleEntry } from "./console-entry.ts";
import { TimedOut, within } from "./page-world.ts";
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
 *   and reload, pauses the agent: its calls answer `paused` until the user hands the pane back. Switching the tools off
 *   never takes the pane back from the user.
 * - While the agent drives, each main-frame navigation and redirect is checked against the dev server's hosts and the
 *   ones the user allowed, by the URL the page is actually sent to; another is stopped and answered as `blocked`. Hosts
 *   always allowed stay allowed between calls, since a page goes on navigating after a call returns; a host allowed once
 *   lapses when its call ends.
 * - A call the server cancels is skipped if it hasn't started, and sends nothing more if it has; the guards stay up.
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
  /** The hosts the project always allows and its own dev servers', as the latest call gave them. */
  always: string[];
  own: string[];
  /** The hosts allowed once, for the call under way; none between calls. */
  once: string[];
  /** The call under way's signal, which the server aborts to cancel it; null between calls. */
  current: AbortSignal | null;
  /** The tools were switched off while the pane was busy or the user's: shown as off once it is free. */
  stopped: boolean;
  /** A host the page was stopped from going to since the agent last heard. */
  blocked: string | null;
  page: AgentPage;
  queue: Promise<unknown>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const failed = (text: string): BrowserOutcome => ({ kind: "failed", message: text });
/** An action's failure that is its own answer, not a sign that no element matched. */
const telling = (err: unknown) =>
  err instanceof PausedError || err instanceof CancelledError || err instanceof TimedOut;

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
  /** Whether the agent may be on `url` now: the project's dev server, or a host the user allowed. */
  const mayGo = (s: Session, url: string) => agentMayOpen(url, [...s.always, ...s.once], s.own);
  /**
   * Whether the page is going where the agent may not take it: while the agent drives, a main-frame address not
   * allowed. Each guard asks this one question; a refused host is kept to answer the agent with.
   */
  const refused = (s: Session, url: string, mainFrame = true): boolean => {
    if (s.state !== "driving" || !mainFrame || mayGo(s, url)) return false;
    s.blocked = webHost(url) ?? s.blocked;
    return true;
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
      always: [],
      own: [],
      once: [],
      current: null,
      stopped: false,
      blocked: null,
      page: createAgentPage(
        contents.debugger,
        {
          generation: () => s.generation,
          paused: () => s.state === "paused",
          acting: (on) => void (s.acting = on),
          cancelled: () => s.current?.aborted ?? false,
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
      if (typeof url === "string") refused(s, url);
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
      if (refused(s, url, mainFrame)) event.preventDefault();
    };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    // Every main-frame navigation starts here, the ones that skip will-navigate too: one not allowed is stopped.
    contents.on("did-start-navigation", (event, ...args) => {
      const { url, mainFrame } = navigationOf([event, ...args]);
      if (refused(s, url, mainFrame)) contents.stop();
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
        // The user took the pane while it loaded (their load aborts the agent's): where it is now is theirs.
        if (s.state === "paused") throw new PausedError();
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
        ).catch((err: unknown) => (telling(err) ? Promise.reject(err) : false));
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

  async function turn(pane: AgentPane, s: Session, asked: AgentRequest, signal: AbortSignal): Promise<BrowserOutcome> {
    // Cancelled while it waited its turn: the pane isn't touched.
    if (signal.aborted) return failed(BROWSER_AGENT_COPY.cancelled);
    if (s.state === "paused") return { kind: "paused" };
    const { call, allowed, once, own } = asked;
    [s.always, s.once, s.own, s.current, s.stopped] = [allowed, once, own, signal, false];
    try {
      // The page the pane shows may be one the agent was never let open: the user's, or one no guard heard.
      const refusal = call.action === "open" ? null : shown(pane, s);
      if (refusal) return refusal;
      set(pane, s, "driving");
      return await act(pane, s, call);
    } catch (err) {
      return err instanceof PausedError ? { kind: "paused" } : failed(message(err));
    } finally {
      // Allow once is for this call alone.
      [s.once, s.current] = [[], null];
      if (s.stopped && s.state === "driving") stop(pane, s);
    }
  }

  function stop(pane: AgentPane, s: Session) {
    s.stopped = false;
    set(pane, s, "off");
  }

  return {
    /** Carries out one call; the outcome says what happened, or why nothing did. `signal` cancels it. */
    async drive(asked: AgentRequest, signal: AbortSignal = new AbortController().signal): Promise<BrowserOutcome> {
      const pane = await find(asked.dir, asked.story);
      if (!("contents" in pane)) return pane;
      const s = sessionOf(pane);
      // One call at a time per pane, in the order asked.
      const next = s.queue.then(() => turn(pane, s, asked, signal));
      s.queue = next.catch(() => {});
      return next;
    },
    /**
     * Whether the pane may go where its page opens a window to (a link with target=_blank, `window.open`), which it
     * does itself: while the agent drives, only where the agent may go; the host is then answered as blocked.
     */
    popup(pane: AgentPane, url: string): boolean {
      const s = sessions.get(pane);
      return !s || !refused(s, url);
    },
    /** The user took the pane (its address bar, back, forward or reload): the agent pauses. */
    took(pane: AgentPane) {
      const s = sessions.get(pane);
      if (s?.state === "driving") set(pane, s, "paused");
    },
    /** The user handed the pane back: the agent may drive again, unless its tools were switched off meanwhile. */
    handBack(pane: AgentPane) {
      const s = sessions.get(pane);
      if (s?.state !== "paused") return;
      if (s.stopped) stop(pane, s);
      else set(pane, s, "driving");
    },
    /**
     * Project `dir`'s browser tools were switched off: its pane's agent stops. A pane the user holds stays theirs, and
     * one a call is still using keeps its guards up until the call ends (the server cancels its own calls).
     */
    off(dir: string) {
      for (const pane of panes()) {
        const s = sessions.get(pane);
        if (pane.dir !== dir || !s) continue;
        if (s.state === "paused" || s.current) s.stopped = true;
        else stop(pane, s);
      }
    },
  };
}

export type AgentBrowser = ReturnType<typeof createAgentBrowser>;
