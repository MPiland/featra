import { BrowserWindow } from "electron";
import { IPC } from "@featra/client/bridge";
import { assertNever } from "@featra/work-format/guards";
import { createAgentBrowser, type AgentPane } from "./agent-browser.ts";
import { onPaneOpen, openPanes, type BrowserHandle } from "./browser-pane.ts";
import { checkOpens } from "./dev-pages.ts";

/** Each pane as its agent drives it, made once so the driver keeps one session per pane. */
const agentPanes = new WeakMap<BrowserHandle, AgentPane>();

/** A pane as its agent drives it: Electron's contents, whose events the driver hears by name. */
function asAgentPane(pane: BrowserHandle): AgentPane {
  const made = agentPanes.get(pane);
  if (made) return made;
  const { contents } = pane;
  const agentPane: AgentPane = {
    key: pane.key,
    dir: pane.dir,
    agent: (state) => pane.agent(state),
    contents: {
      getURL: () => contents.getURL(),
      getTitle: () => contents.getTitle(),
      loadURL: (url) => contents.loadURL(url),
      stop: () => contents.stop(),
      isDestroyed: () => contents.isDestroyed(),
      on: (event, listener) => {
        switch (event) {
          case "did-navigate":
            return contents.on(event, listener);
          case "did-start-navigation":
            return contents.on(event, listener);
          case "console-message":
            return contents.on(event, listener);
          case "input-event":
            return contents.on(event, listener);
          case "will-navigate":
            return contents.on(event, listener);
          case "will-redirect":
            return contents.on(event, listener);
          default:
            return assertNever(event);
        }
      },
      debugger: contents.debugger,
    },
  };
  agentPanes.set(pane, agentPane);
  return agentPane;
}

/**
 * The app's one agent driver (STORY-40, ADR 0050), over the windows' Browser panes: the server's `browser` asks are
 * carried out here, and the window's took and hand-back reach it by pane.
 */
export const agentBrowser = createAgentBrowser({
  panes: () => openPanes().map(asAgentPane),
  request: (target) => {
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed()) w.webContents.send(IPC.browserAgentOpen, target);
  },
  onOpen: (listener) => onPaneOpen((pane) => listener(asAgentPane(pane))),
});

export const agentTook = (pane: BrowserHandle | null) => pane && agentBrowser.took(asAgentPane(pane));
export const agentHandBack = (pane: BrowserHandle | null) => pane && agentBrowser.handBack(asAgentPane(pane));
export const agentOff = (dir: string) => agentBrowser.off(dir);
export const agentOn = (dir: string) => agentBrowser.on(dir);
export const agentDone = (dir: string) => agentBrowser.done(dir);

// A pane's page opening a window (target=_blank, window.open) goes there in the pane: only where its agent may go. A
// page no open pane shows (one closing) goes nowhere.
checkOpens((contents, url) => {
  const pane = openPanes().find((p) => p.contents === contents);
  return pane ? agentBrowser.popup(asAgentPane(pane), url) : false;
});
