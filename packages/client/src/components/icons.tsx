import type { ReactNode } from "react";
import type { ViewId } from "../views.ts";

/** Stroke icons from the approved mockup (docs/mockups/app.html). Decorative: the control carries the label. */
function Icon({ children, size = 16, name }: { children: ReactNode; size?: number; name?: string }) {
  return (
    <svg
      className="i"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-icon={name}
    >
      {children}
    </svg>
  );
}

export const MenuIcon = () => (
  <Icon>
    <path d="M4 6h16M4 12h12M4 18h8" />
  </Icon>
);
export const SidebarIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M9 5v14" />
  </Icon>
);
/** A chat's changed files (STORY-26). */
export const ChangesIcon = () => (
  <Icon>
    <path d="M6 3v18M18 3v18M3 8h6M15 16h6M18 13v6" />
  </Icon>
);
/** The Browser pane (STORY-74), and an agent's use of it (STORY-40). */
export const BrowserIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3.5 6 3.5 9s-.5 6-3.5 9c-3-3-3.5-6-3.5-9s.5-6 3.5-9" />
  </Icon>
);
export const BrowserToolsIcon = () => (
  <Icon>
    <path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M4 8h16M4 10v6a2 2 0 0 0 2 2h4M13 12l7 3-3 1.5L15.5 20z" />
  </Icon>
);
export const PlusIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const BackIcon = () => (
  <Icon>
    <path d="M15 6l-6 6 6 6" />
  </Icon>
);
export const ForwardIcon = () => (
  <Icon>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);
export const ReloadIcon = () => (
  <Icon>
    <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />
  </Icon>
);
export const ChevronRightIcon = () => (
  <Icon size={14}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);
export const ChevronDownIcon = () => (
  <Icon size={14}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);
/** Up and down chevrons: the button opens a list to choose from. */
export const ChevronsIcon = () => (
  <Icon size={14}>
    <path d="M8 9l4-4 4 4M16 15l-4 4-4-4" />
  </Icon>
);
export const CheckIcon = () => (
  <Icon size={14}>
    <path d="M5 12l5 5 9-10" />
  </Icon>
);
export const CircleIcon = () => (
  <Icon size={14}>
    <circle cx="12" cy="12" r="7" />
  </Icon>
);
export const MinimizeIcon = () => (
  <Icon>
    <path d="M6 12h12" />
  </Icon>
);
export const MaximizeIcon = () => (
  <Icon name="maximize">
    <rect x="6" y="6" width="12" height="12" rx="1" />
  </Icon>
);
/** Two overlapping squares: the window is maximized or full screen, and this puts it back. */
export const RestoreIcon = () => (
  <Icon name="restore">
    <rect x="5" y="9" width="10" height="10" rx="1" />
    <path d="M9 9V6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3" />
  </Icon>
);
/** A beetle: the row is a bug (STORY-13). */
export const BugIcon = () => (
  <Icon size={14} name="bug">
    <rect x="8" y="7" width="8" height="12" rx="4" />
    <path d="M10 7a2 2 0 0 1 4 0M12 11v8M4 9l4 2M20 9l-4 2M4 15h4M20 15h-4M5 20l3-2M19 20l-3-2" />
  </Icon>
);
/** A warning (STORY-62): a triangle with an exclamation mark, beside a notice that needs a look. */
export const WarningIcon = () => (
  <Icon size={14} name="warning">
    <path d="M12 4 21.5 20h-19z" />
    <path d="M12 10v4.5M12 17.2v.3" />
  </Icon>
);
/** A feature's progress (STORY-24): bars of stories done. */
export const ProgressIcon = () => (
  <Icon>
    <path d="M5 20v-6M12 20V8M19 20V4" />
  </Icon>
);
/** A clipboard with a tick: a feature's review (STORY-69). */
export const ReviewIcon = () => (
  <Icon>
    <path d="M9 4h6v3H9zM7 5.5H5V20h14V5.5h-2M9 13.5l2 2 4-4" />
  </Icon>
);
/** An arrow up: Send, in the composer (STORY-82). */
export const SendIcon = () => (
  <Icon name="send">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Icon>
);
/** A filled square: Stop the agent's turn, in Send's place (STORY-82). */
export const StopIcon = () => (
  <Icon name="stop">
    <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />
  </Icon>
);
/** A microphone: dictate a message with the OS's dictation, in the composer (STORY-85). */
export const MicIcon = () => (
  <Icon name="mic">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </Icon>
);
/** A page with a folded corner: an attached file that isn't an image (STORY-84). */
export const FileIcon = () => (
  <Icon name="file">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

const viewPaths: Record<ViewId, ReactNode> = {
  work: <path d="M4 6h16M4 12h16M4 18h10" />,
  inbox: <path d="M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5" />,
  // A clipboard with a check: scenarios to run (STORY-93).
  uat: <path d="M9 4h6v3H9zM9 5H6v15h12V5h-3M9 13l2 2 4-4" />,
  artifacts: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  plugins: <path d="M9 4h6v4a2 2 0 1 1 0 0M4 9h4a2 2 0 1 1 0 0v6H4zM9 20v-4a2 2 0 1 0 0 0h6v4zM20 9v6h-4" />,
  settings: (
    <g>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </g>
  ),
};

export function ViewIcon({ view, size }: { view: ViewId; size?: number }) {
  return <Icon size={size ?? 16}>{viewPaths[view]}</Icon>;
}
