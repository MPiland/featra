import type { Menu, Tray } from "electron";
import type { BrowserHandle } from "./browser-pane.ts";
import type { EvidenceOpening } from "./evidence-open.ts";

/**
 * E2E runs set FEATRA_E2E=1. What differs is only where Featra meets the OS: notifications and "show in File Explorer"
 * are recorded, folder dialogs answer with folders the test queued, a restart only quits (a relaunched app would escape the test), and the tray is reachable
 * from the test (Playwright can't click the real notification area).
 */
export const e2e = process.env.FEATRA_E2E === "1";

export interface TestHooks {
  notices: string[];
  shownInFolder: string[];
  /** Links Featra asked the OS browser to open (a story's PR). */
  openedExternal: string[];
  /** Text Featra put on the clipboard (STORY-68's Copy on a command). */
  copied: string[];
  /** Evidence copies Featra gave the OS (STORY-72): opened, or shown in their folder. */
  openedFiles: EvidenceOpening[];
  /** The Preview windows Featra opened (STORY-25): the dev server's URL and the window's title. */
  previews: { url: string; title: string }[];
  /** The Browser panes open now (STORY-74), to read the page they show; set once the pane module loads. */
  browserPanes?: () => BrowserHandle[];
  /** Folders the next folder dialogs return, in order; an empty queue is a cancelled dialog. */
  folderPicks: string[];
  /** Titles of the folder dialogs Featra opened. */
  folderDialogs: string[];
  /** Files the next file dialogs return (STORY-84), a list per dialog; an empty queue is a cancelled dialog. */
  filePicks: string[][];
  /** How many file dialogs Featra opened. */
  fileDialogs: number;
  /** The actions Featra sent the OS to start its dictation (STORY-85), recorded instead of sent. */
  dictation: string[];
  /** The desktop notifications Featra showed (STORY-7), each with the click a user would make. */
  notifications: ShownNotification[];
  /** Whether Featra counts as focused, for the test to set; null leaves it to the window. */
  focused: boolean | null;
  /** The taskbar and Dock badge as Featra last set it (STORY-67), by the OS call that set it. */
  badge: BadgeRecord;
  tray?: Tray;
  trayMenu?: Menu;
}

/**
 * The badge calls Featra made: the Dock text, the launcher count, and the taskbar overlay as Electron took it (its size
 * in screen points, and whether the image is empty) with its description; null once cleared.
 */
export interface BadgeRecord {
  /**
   * Every call in order: the badge's (what it showed, "" for none) and the tray's (its tooltip, and whether the icon
   * had the dot), and whether the window was on screen when it was made.
   */
  calls: BadgeCall[];
  dock?: string;
  launcher?: number;
  overlay?: { label: string; description: string; width: number; height: number; empty: boolean } | null;
}

/** One badge call: on the taskbar, Dock or launcher (`badge`), or on the tray icon (`tray`, with `dot`). */
export interface BadgeCall {
  on: "badge" | "tray";
  shows: string;
  visible: boolean;
  dot?: boolean;
}

/** A notification as the test sees it: what it said, and a way to click it. */
export interface ShownNotification {
  title: string;
  body: string;
  click: () => void;
}

export const testHooks: TestHooks = {
  notices: [],
  shownInFolder: [],
  openedExternal: [],
  copied: [],
  openedFiles: [],
  previews: [],
  folderPicks: [],
  folderDialogs: [],
  filePicks: [],
  fileDialogs: 0,
  dictation: [],
  notifications: [],
  focused: null,
  badge: { calls: [] },
};

declare global {
  /** Set only in E2E runs, for the test to read through Playwright's main-process evaluate. */
  var featraTest: TestHooks | undefined;
}
if (e2e) globalThis.featraTest = testHooks;
