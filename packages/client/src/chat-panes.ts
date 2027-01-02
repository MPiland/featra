/**
 * The panes about a chat's own work that its header and the View menu open (FEAT-14): they share the right slot with
 * the card, one at a time. The next one adds its id here, and its entries where the types ask for them.
 */
import { FOLDER_CHANGES_COPY } from "@featra/work-format/folder-changes";
import type { AppShortcut } from "./shortcuts.ts";

export const CHAT_PANE_IDS = ["changes"] as const;
export type ChatPaneId = (typeof CHAT_PANE_IDS)[number];

export interface ChatPaneDef {
  id: ChatPaneId;
  /** Its name in the header, the menu and its own bar. */
  title: string;
  shortcut: AppShortcut;
}

export const CHAT_PANES: Record<ChatPaneId, ChatPaneDef> = {
  changes: { id: "changes", title: FOLDER_CHANGES_COPY.title, shortcut: "toggleChanges" },
};

/** What the open chat tells the app of its panes: the one that shows, and how to open or close one. */
export interface ChatPaneControls {
  shown: ChatPaneId | null;
  toggle: (pane: ChatPaneId) => void;
}
