// The fake Browser pane host (STORY-74): the server's dev server start and stop, and the host's view. Both are the
// platform's to prove (a process, a port, Chromium); the fake records each call and lets a test push the page's state.
import { act } from "@testing-library/react";
import { screenshotName } from "@featra/work-format/attachments";
import { NO_ANNOTATIONS, type AnnotationsState, type TakenAnnotations } from "../src/annotations.ts";
import type { BrowserBridge, BrowserLayout, BrowserState, BrowserTarget } from "../src/browser.ts";
import { BLANK_STATE } from "../src/browser.ts";
import type { AgentBrowserState } from "@featra/work-format/browser-agent";

export function fakeBrowserHost(calls: string[], start?: BrowserBridge["start"]) {
  const listeners = new Set<(key: string, state: BrowserState) => void>();
  const escapes = new Set<(key: string) => void>();
  const annotated = new Set<(key: string, state: AnnotationsState) => void>();
  const agents = new Set<(key: string, state: AgentBrowserState) => void>();
  const agentOpens = new Set<(target: BrowserTarget) => void>();
  /** What each pane was opened on, by key. */
  const targets = new Map<string, BrowserTarget>();
  /** The pane keys each start and stop named, in order. */
  const keys: string[] = [];
  /** The host's calls, in order: `open:key`, `navigate:key:url`, and so on; start and stop also go to `calls`. */
  const log: string[] = [];
  /** Each pane's last layout, by key. */
  const layouts = new Map<string, BrowserLayout>();
  const open = new Set<string>();
  /** Each time the user took a pane from its agent: its key, and how many `log` entries came before. */
  const took: { key: string; at: number }[] = [];
  /** The keys of each pane the user handed back to its agent, in order. */
  const handedBack: string[] = [];
  /** Each pane's annotations as the main process last said them, by key. */
  const lists = new Map<string, AnnotationsState>();
  /** Where the main process saved each taken screenshot: the folder Send's files go in. */
  const saved = "/data/attachments/take";
  const tell = (key: string, state: AnnotationsState) => {
    lists.set(key, state);
    for (const l of annotated) l(key, state);
  };
  const bridge: BrowserBridge = {
    start: async (dir, id, key) => {
      calls.push(`browserStart:${dir}:${id}`);
      keys.push(key);
      return start ? start(dir, id, key) : { ok: true, url: "http://localhost:5173/" };
    },
    stop: async (dir, id, key) => {
      calls.push(`browserStop:${dir}:${id}`);
      keys.push(key);
    },
    open: (key, target) => {
      open.add(key);
      targets.set(key, target);
      log.push(`open:${key}`);
    },
    focus: (key) => void log.push(`focus:${key}`),
    onEscape: (listener) => {
      escapes.add(listener);
      return () => void escapes.delete(listener);
    },
    layout: (key, layout) => void layouts.set(key, layout),
    navigate: (key, url) => void log.push(`navigate:${key}:${url}`),
    back: (key) => void log.push(`back:${key}`),
    forward: (key) => void log.push(`forward:${key}`),
    reload: (key) => void log.push(`reload:${key}`),
    close: (key) => {
      open.delete(key);
      log.push(`close:${key}`);
    },
    onState: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    // Annotate (STORY-75): the main process owns the list (its tests prove it); the fake records each ask.
    annotate: (key, on) => void log.push(`annotate:${key}:${on}`),
    editAnnotation: (key, id) => void log.push(`edit:${key}:${id}`),
    comment: (key, id, text) => void log.push(`comment:${key}:${id}:${text}`),
    removeAnnotation: (key, id) => void log.push(`remove:${key}:${id}`),
    // Send (STORY-76): the main process hands over the list, with its screenshots saved, and says the pane has none;
    // a UAT run (STORY-96) names the ones it takes, and the rest stay (the desktop's tests prove the take itself).
    takeAnnotations: async (key, first, ids) => {
      log.push(ids ? `take:${key}:${ids.join(",")}` : `take:${key}`);
      const all = lists.get(key) ?? NO_ANNOTATIONS;
      const list = all.list.filter((a) => !ids || ids.includes(a.id));
      const taken: TakenAnnotations = {
        list,
        files: list.map((a, i) => (a.screenshot ? `${saved}/${screenshotName(first + i)}` : null)),
      };
      const rest = all.list.filter((a) => !list.includes(a));
      if (list.length) tell(key, ids ? { ...all, list: rest, editing: null } : NO_ANNOTATIONS);
      return taken;
    },
    onAnnotations: (listener) => {
      annotated.add(listener);
      return () => void annotated.delete(listener);
    },
    // An agent drives the pane (STORY-40): the main process proves the pause; the fake records the user's asks apart
    // from `log`, each `took` with where in `log` it came, so the page's own steps read as they did before.
    took: (key) => void took.push({ key, at: log.length }),
    handBack: (key) => void handedBack.push(key),
    onAgent: (listener) => {
      agents.add(listener);
      return () => void agents.delete(listener);
    },
    onAgentOpen: (listener) => {
      agentOpens.add(listener);
      return () => void agentOpens.delete(listener);
    },
  };
  /** The one pane's view open now. */
  const current = () => {
    const shown = [...open];
    if (shown.length !== 1) throw new Error(`Expected one open Browser view, found ${shown.length}.`);
    return shown[0]!;
  };
  return {
    bridge,
    log,
    open,
    targets,
    keys,
    took,
    handedBack,
    current,
    /** The open pane's last layout. */
    layout: () => layouts.get(current()),
    /** The host says where the open pane's page is now. */
    push: (state: Partial<BrowserState>) =>
      act(async () => {
        const key = current();
        for (const l of listeners) l(key, { ...BLANK_STATE, ...state });
      }),
    /** The main process says the open pane's annotations now. */
    annotations: (state: AnnotationsState) =>
      act(async () => {
        tell(current(), state);
      }),
    /** The main process says how the open pane's agent is doing. */
    agent: (state: AgentBrowserState) =>
      act(async () => {
        const key = current();
        for (const l of agents) l(key, state);
      }),
    /** An agent asks for a pane on `target`. */
    agentOpen: (target: BrowserTarget) =>
      act(async () => {
        for (const l of agentOpens) l(target);
      }),
    /** Escape is pressed in the open pane's page. */
    escape: () =>
      act(async () => {
        const key = current();
        for (const l of escapes) l(key);
      }),
  };
}
