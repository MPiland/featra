/** The top-level views. Order here is the order in the sidebar. */
export type ViewId = "work" | "inbox" | "uat" | "artifacts" | "plugins" | "settings";

export interface ViewDef {
  id: ViewId;
  title: string;
  /** Top of the sidebar, or pinned to its foot (below the chat list). */
  placement: "top" | "bottom";
  /** Shown until the story that builds the view lands. */
  placeholder: string;
  /**
   * Whether the sidebar and the Go menu offer it. A view that isn't built yet stays out of the navigation, so nothing
   * there leads to a placeholder (STORY-80); its route and placeholder stay, and it comes back when it is built.
   */
  inNav: boolean;
  /** Offered only while the current project has this setting on, and never in the Go menu: UAT (STORY-93). */
  onlyWith?: "uat";
}

export const VIEWS: readonly ViewDef[] = [
  {
    id: "work",
    title: "Work",
    placement: "top",
    inNav: true,
    placeholder: "Your features and stories will show here.",
  },
  {
    id: "inbox",
    title: "Inbox",
    placement: "top",
    inNav: true,
    placeholder: "Questions and approvals from your agents will show here.",
  },
  {
    id: "uat",
    title: "UAT",
    placement: "top",
    inNav: true,
    onlyWith: "uat",
    placeholder: "Features waiting for you to test them will show here.",
  },
  {
    id: "artifacts",
    title: "Artifacts",
    placement: "top",
    inNav: false,
    placeholder: "Files your agents produce will show here.",
  },
  {
    id: "plugins",
    title: "Plugins",
    placement: "bottom",
    inNav: false,
    placeholder: "Plugins you can turn on for chats will show here.",
  },
  {
    id: "settings",
    title: "Settings",
    placement: "bottom",
    inNav: true,
    placeholder: "App and project settings will show here.",
  },
];

/** The views the navigation offers: the sidebar's entries, and the Go menu's but Settings. */
export const NAV_VIEWS: readonly ViewDef[] = VIEWS.filter((v) => v.inNav && v.onlyWith === undefined);

/** The sidebar's views: the navigation's, and those a project setting turns on when it is on (STORY-93). */
export const sidebarViews = (on: { uat: boolean }): readonly ViewDef[] =>
  VIEWS.filter((v) => v.inNav && (v.onlyWith === undefined || on[v.onlyWith]));

export const DEFAULT_VIEW: ViewId = "work";

export function viewDef(id: ViewId): ViewDef {
  const def = VIEWS.find((v) => v.id === id);
  if (!def) throw new Error(`Unknown view: ${id}`);
  return def;
}
