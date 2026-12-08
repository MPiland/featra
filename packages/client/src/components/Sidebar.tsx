import type { ReactNode } from "react";
import { CHAT_COPY } from "../chats.ts";
import { INBOX_COPY } from "../inbox.ts";
import type { ProjectRef } from "../projects.ts";
import { NAV_VIEWS, sidebarViews, type ViewDef, type ViewId } from "../views.ts";
import { shortcutOf, type Shortcut } from "../shortcuts.ts";
import { ButtonSizeContext, buttonTip } from "./controls/Button.tsx";
import { PlusIcon, ViewIcon } from "./icons.tsx";

export interface SidebarProps {
  collapsed: boolean;
  /** The view in front, or null while a chat is. */
  current: ViewId | null;
  onOpen: (view: ViewId) => void;
  /** The project switcher, at the top. */
  switcher: ReactNode;
  /** The project whose chats the list shows. */
  project: ProjectRef | null;
  /** The host platform, for the shortcut the New chat row shows on hover. */
  platform: string;
  /** Opens the role picker for a new chat in the project. */
  onNewChat: () => void;
  /** The project's chat list (STORY-21), between the top views and the foot. */
  chats: ReactNode;
  /** How many are waiting in a view, shown beside its name (the Inbox, STORY-7). Zero shows nothing. */
  counts?: Partial<Record<ViewId, number>>;
  /** Whether the current project has UAT on, which adds the UAT view (STORY-93). */
  uat?: boolean;
}

const NO_COUNTS: Record<string, number> = {};
const NO_SHORTCUTS: Partial<Record<ViewId, Shortcut | undefined>> = {};

function NavList({
  views,
  current,
  onOpen,
  counts = NO_COUNTS,
  shortcuts = NO_SHORTCUTS,
  tipAbove = false,
}: {
  views: ViewDef[];
  current: ViewId | null;
  onOpen: (v: ViewId) => void;
  counts?: Partial<Record<ViewId, number>>;
  /** A view's app shortcut, shown in its tooltip and set as `aria-keyshortcuts` (STORY-78 AC5). */
  shortcuts?: Partial<Record<ViewId, Shortcut | undefined>>;
  /** The list sits at the window's foot, so its tooltips go above. */
  tipAbove?: boolean;
}) {
  return (
    <ul className="navlist">
      {views.map((v) => (
        <li key={v.id}>
          <button
            type="button"
            className={[v.id === current ? "nav on" : "nav", tipAbove ? "tip-above" : ""].filter(Boolean).join(" ")}
            data-control="nav"
            data-tip={buttonTip({ shortcut: shortcuts[v.id] })}
            aria-keyshortcuts={shortcuts[v.id]?.keys}
            aria-current={v.id === current ? "page" : undefined}
            onClick={() => onOpen(v.id)}
          >
            <ViewIcon view={v.id} />
            {v.title}
            {(counts[v.id] ?? 0) > 0 && (
              <span className="nav-count" data-count={counts[v.id]}>
                <span aria-hidden="true">{counts[v.id]}</span>
                <span className="sr-only">{`, ${counts[v.id]} ${INBOX_COPY.waiting}`}</span>
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A collapsed sidebar is `inert`: out of the tab order and hidden from assistive tech, not just squeezed to 0px. */
export function Sidebar({
  collapsed,
  current,
  onOpen,
  switcher,
  project,
  platform,
  onNewChat,
  chats,
  counts,
  uat = false,
}: SidebarProps) {
  const newChat = shortcutOf("newChat", platform);
  return (
    <nav id="sidebar" className="side" aria-label="Featra" inert={collapsed} data-collapsed={collapsed}>
      {switcher}
      <ul className="navlist">
        <li>
          <button
            type="button"
            className="nav new-chat"
            data-control="nav"
            disabled={!project}
            data-shortcut={newChat?.label}
            aria-keyshortcuts={newChat?.keys}
            onClick={onNewChat}
          >
            <PlusIcon />
            {CHAT_COPY.newChat}
          </button>
        </li>
      </ul>
      <NavList
        views={sidebarViews({ uat }).filter((v) => v.placement === "top")}
        current={current}
        onOpen={onOpen}
        counts={counts}
      />
      <section key={project?.dir} className="chats" aria-label={CHAT_COPY.chats} data-project={project?.dir}>
        {/* A chat row's buttons (Archive) are a row's: small. */}
        <ButtonSizeContext value="sm">{chats}</ButtonSizeContext>
      </section>
      <NavList
        views={NAV_VIEWS.filter((v) => v.placement === "bottom")}
        current={current}
        onOpen={onOpen}
        shortcuts={{ settings: shortcutOf("settings", platform) }}
        tipAbove
      />
    </nav>
  );
}
