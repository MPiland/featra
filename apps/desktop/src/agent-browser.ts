import { BROWSER_AGENT_COPY, BROWSER_LIMITS, type BrowserOutcome } from "@featra/work-format";
import { isRecord } from "@featra/work-format/guards";
import { act, failed, message, refused, set, shown, stop, type Session } from "./agent-act.ts";
import { createAgentPage, PausedError } from "./agent-page.ts";
import { consoleEntry } from "./console-entry.ts";
import {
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
 *   clears the bar at once, a paused one included: the pane is just the user's (STORY-83).
 * - The bar shows from the agent's first call in a turn until the turns that drove the pane end (STORY-83): the server
 *   says so (`done`). A pane the user holds then stays theirs until Hand back. The guards run while it shows.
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

export function createAgentBrowser(deps: AgentBrowserDeps) {
  const { panes, request, onOpen, openMs = 10_000, loadMs = 15_000, actMs } = deps;
  const sessions = new WeakMap<AgentPane, Session>();
  /** The panes still open: a closed one isn't driven. */
  const live = () => panes().filter((p) => !p.contents.isDestroyed());
  /** Project `dir`'s panes the agent has driven, with what the driver knows of each. */
  const sessionsOf = (dir: string) =>
    panes().flatMap((pane): [AgentPane, Session][] => {
      const s = sessions.get(pane);
      return pane.dir === dir && s ? [[pane, s]] : [];
    });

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
      ended: false,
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

  async function turn(pane: AgentPane, s: Session, asked: AgentRequest, signal: AbortSignal): Promise<BrowserOutcome> {
    // Cancelled while it waited its turn: the pane isn't touched.
    if (signal.aborted) return failed(BROWSER_AGENT_COPY.cancelled);
    // A call means a turn is driving the pane with its tools on: an earlier turn's end, or an off, no longer applies.
    [s.ended, s.stopped] = [false, false];
    if (s.state === "paused") return { kind: "paused" };
    const { call, allowed, once, own } = asked;
    [s.always, s.once, s.own, s.current] = [allowed, once, own, signal];
    try {
      // The page the pane shows may be one the agent was never let open: the user's, or one no guard heard.
      const refusal = call.action === "open" ? null : shown(pane, s);
      if (refusal) return refusal;
      set(pane, s, "driving");
      return await act(pane, s, call, loadMs);
    } catch (err) {
      return err instanceof PausedError ? { kind: "paused" } : failed(message(err));
    } finally {
      // Allow once is for this call alone.
      [s.once, s.current] = [[], null];
      // Off means off, a pane the user took during the call included; a turn's end leaves the user's pane theirs.
      if (s.stopped || (s.ended && s.state === "driving")) stop(pane, s);
    }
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
    /**
     * The user handed the pane back: the agent may drive again, unless its tools were switched off or its turn ended
     * meanwhile.
     */
    handBack(pane: AgentPane) {
      const s = sessions.get(pane);
      if (s?.state !== "paused") return;
      if (s.stopped || s.ended) stop(pane, s);
      else set(pane, s, "driving");
    },
    /**
     * Project `dir`'s browser tools were switched off: its pane's agent stops at once, a pane the user holds included
     * (STORY-83: off means off). One a call is still using keeps its guards up until the call ends (the server cancels
     * its own calls).
     */
    off(dir: string) {
      for (const [pane, s] of sessionsOf(dir)) {
        if (s.current) s.stopped = true;
        else stop(pane, s);
      }
    },
    /**
     * The turns that drove project `dir`'s pane ended (STORY-83): its bar clears. A pane the user holds stays theirs
     * until Hand back, and one a call is still using keeps its guards up until the call ends.
     */
    done(dir: string) {
      for (const [pane, s] of sessionsOf(dir)) {
        if (s.state === "paused" || s.current) s.ended = true;
        else stop(pane, s);
      }
    },
    /**
     * Project `dir`'s browser tools were switched on again: an off still waiting on a call under way is dropped, so the
     * pane stays the agent's.
     */
    on(dir: string) {
      for (const [, s] of sessionsOf(dir)) s.stopped = false;
    },
  };
}

export type AgentBrowser = ReturnType<typeof createAgentBrowser>;
