import type { AgentBrowserState, BrowserCall } from "@featra/work-format";
import { isRecord } from "@featra/work-format/guards";
import type { Cdp } from "./page-world.ts";

/*
 * The shapes the agent driver (agent-browser.ts) works on, and how it reads Electron's events.
 */

/** The page's events the driver hears. */
export type AgentEvent =
  | "did-navigate"
  | "did-start-navigation"
  | "console-message"
  | "input-event"
  | "will-navigate"
  | "will-redirect";
/** Each comes with Electron's event first, which a navigation's listener may prevent. */
export type AgentListener = (event: { preventDefault: () => void }, ...args: unknown[]) => void;

/** What the driver needs of a pane's page. */
export interface AgentContents {
  getURL: () => string;
  getTitle: () => string;
  loadURL: (url: string) => Promise<void>;
  /** Stops the navigation under way. */
  stop: () => void;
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
  /** The hosts the user always allows in the project: they stay allowed after the call, until the next says again. */
  allowed: string[];
  /** The hosts the user allowed once, for this call alone. */
  once: string[];
  /** The hosts of the project's own dev servers (`webHost`), which the agent opens without asking. */
  own: string[];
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
  /** How long any other action may take, whole. */
  actMs?: number;
}

/** User input in the page that pauses the agent: a press, a key, a wheel or a touch. Moving the mouse doesn't. */
export const PAUSING = new Set([
  "mouseDown",
  "mouseWheel",
  "rawKeyDown",
  "keyDown",
  "char",
  "touchStart",
  "gestureScrollBegin",
]);

/** A navigation's URL and frame, as Electron gives them: details on the event (Electron 25 on), or the older arguments. */
export function navigationOf(args: unknown[]): { url: string; mainFrame: boolean } {
  const [event, oldUrl, , oldMain] = args;
  const e = isRecord(event) ? event : {};
  const url = typeof e.url === "string" ? e.url : typeof oldUrl === "string" ? oldUrl : "";
  const main = typeof e.isMainFrame === "boolean" ? e.isMainFrame : oldMain !== false;
  return { url, mainFrame: main };
}

/** A page with nothing of anyone's in it: a pane not yet loaded. */
export const blank = (url: string) => url === "" || url === "about:blank";
