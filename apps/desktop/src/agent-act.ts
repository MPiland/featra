import {
  agentMayOpen,
  BROWSER_AGENT_COPY,
  webHost,
  type AgentBrowserState,
  type BrowserCall,
  type BrowserOutcome,
} from "@featra/work-format";
import { assertNever } from "@featra/work-format/guards";
import { CancelledError, PausedError, type AgentPage } from "./agent-page.ts";
import { blank, type AgentPane } from "./agent-pane.ts";
import { TimedOut, within } from "./page-world.ts";

/**
 * One call of an agent's on the Browser pane, carried out (STORY-40, ADR 0050): what agent-browser.ts runs once it
 * has found the pane and the call may go ahead, the session it acts on, and the guards' one question.
 */

/** What the driver knows of one pane while an agent drives it. */
export interface Session {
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
  /** The turns that drove the pane ended while it was busy or the user's (STORY-83): shown as off once it is free. */
  ended: boolean;
  /** A host the page was stopped from going to since the agent last heard. */
  blocked: string | null;
  page: AgentPage;
  queue: Promise<unknown>;
}

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
export const failed = (text: string): BrowserOutcome => ({ kind: "failed", message: text });
/** An action's failure that is its own answer, not a sign that no element matched. */
const telling = (err: unknown) =>
  err instanceof PausedError || err instanceof CancelledError || err instanceof TimedOut;

/** Whether the agent may be on `url` now: the project's dev server, or a host the user allowed. */
export const mayGo = (s: Session, url: string) => agentMayOpen(url, [...s.always, ...s.once], s.own);

/** Shows `state` on `pane`, if it changed. */
export const set = (pane: AgentPane, s: Session, state: AgentBrowserState) => {
  if (s.state === state) return;
  s.state = state;
  pane.agent(state);
};
/**
 * Whether the page is going where the agent may not take it: while the agent drives, a main-frame address not
 * allowed. Each guard asks this one question; a refused host is kept to answer the agent with.
 */
export const refused = (s: Session, url: string, mainFrame = true): boolean => {
  if (s.state !== "driving" || !mainFrame || mayGo(s, url)) return false;
  s.blocked = webHost(url) ?? s.blocked;
  return true;
};

/** The agent is off on `pane`: an off or a turn's end waiting on it is done. */
export function stop(pane: AgentPane, s: Session) {
  s.stopped = false;
  s.ended = false;
  set(pane, s, "off");
}

const takeBlocked = (s: Session) => {
  const host = s.blocked;
  s.blocked = null;
  return host;
};

/** Why the agent can't act on the page the pane shows now, or null when it may. */
export function shown(pane: AgentPane, s: Session): BrowserOutcome | null {
  const url = pane.contents.getURL();
  if (blank(url) || mayGo(s, url)) return null;
  const host = webHost(url);
  return host ? { kind: "blocked", host } : failed(BROWSER_AGENT_COPY.notWeb);
}

/** Carries out `call` on `pane`'s page; `loadMs` is how long an open may take. */
export async function act(pane: AgentPane, s: Session, call: BrowserCall, loadMs: number): Promise<BrowserOutcome> {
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
