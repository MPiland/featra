/**
 * STORY-40: the agent driver's tests' panes. Each is a pane's page as Electron's would be (browser-fakes.ts): its
 * contents and debugger, which answers as Chromium's does, and the events a real one emits. What the window is told of
 * the agent is kept in `told`.
 */
import { EventEmitter } from "node:events";
import type { AgentBrowserState, BrowserCall } from "@featra/work-format";
import { createAgentBrowser, type AgentPane, type AgentRequest } from "../src/agent-browser.ts";
import { FakeContents } from "./browser-fakes.ts";

export const WORLD = 7;

export interface TestPane extends AgentPane {
  contents: FakeContents;
  told: AgentBrowserState[];
}

export function fakePane(dir = "/work/app", url = "http://localhost:5173/"): TestPane {
  const contents = new FakeContents();
  contents.url = url;
  contents.debugger.answers["Page.getFrameTree"] = () => ({ frameTree: { frame: { id: "F" } } });
  contents.debugger.answers["Page.createIsolatedWorld"] = () => ({ executionContextId: WORLD });
  const told: AgentBrowserState[] = [];
  return { key: `pane-${dir}`, dir, contents, told, agent: (s) => void told.push(s) };
}

/** A navigation event as Electron 45 gives it: details on the event, which may be prevented. */
export function navigation(url: string, isMainFrame = true) {
  const e = { url, isMainFrame, prevented: false, preventDefault: () => void (e.prevented = true) };
  return e;
}

/** The project's own dev servers, as the server names them. */
export const OWN = ["localhost:5173", "localhost:3000"];

export function setup(open: TestPane[] = [fakePane()], openMs = 1000, actMs = 1000) {
  const panes = [...open];
  const asked: { dir: string; id: string }[] = [];
  const opens = new EventEmitter();
  const driver = createAgentBrowser({
    panes: () => panes,
    request: (target) => void asked.push(target),
    onOpen: (listener) => {
      opens.on("open", listener);
      return () => void opens.off("open", listener);
    },
    openMs,
    loadMs: 1000,
    actMs,
  });
  const drive = (call: BrowserCall, over: Partial<AgentRequest> = {}, signal?: AbortSignal) =>
    driver.drive({ dir: "/work/app", story: null, call, allowed: [], once: [], own: OWN, ...over }, signal);
  return {
    driver,
    drive,
    asked,
    /** The window opens a pane, as it does when asked. */
    open: (pane: TestPane) => {
      panes.push(pane);
      opens.emit("open", pane);
    },
  };
}

/** The page finds `selector`'s element as node 42, laid out at (10, 20)–(110, 60). */
export function answerClick(pane: TestPane) {
  const dbg = pane.contents.debugger;
  dbg.answers["Runtime.evaluate"] = () => ({ result: { objectId: "found" } });
  dbg.answers["DOM.describeNode"] = () => ({ node: { backendNodeId: 42 } });
  dbg.answers["DOM.getContentQuads"] = () => ({ quads: [[10, 20, 110, 20, 110, 60, 10, 60]] });
}
