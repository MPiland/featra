import { NEEDS_COPY } from "@featra/client/bridge";
import { timedSync } from "@featra/server/slow-log";
import { badgeCount } from "./badge.ts";

/** The tray icon's tooltip with no agent waiting. */
export const TRAY_TOOLTIP = "Featra";

/** How the tray icon looks: with the red dot or plain, and its tooltip. */
export interface TrayLook {
  dot: boolean;
  tooltip: string;
}

/** The tray's own calls, each an OS call or image work on the main process's one thread. */
export interface TrayTarget {
  /** Draws the icon with the red dot, once; later calls reuse it. */
  drawDot: () => void;
  /** Sets the icon: with the dot or plain. */
  setIcon: (dot: boolean) => void;
  setToolTip: (text: string) => void;
}

export interface TrayBadge {
  /** Shows `count` on the tray, or the plain icon at 0. The same count again does nothing. */
  show: (count: number) => void;
  /** The tray to set, or undefined once it is gone. A tray made while agents wait gets the count at once. */
  attach: (tray: TrayTarget | undefined) => void;
}

/**
 * The tray's share of the badge (STORY-67): while agents wait on the user, the tray icon has a red dot and its tooltip
 * says how many ("2 agents waiting"), the switcher's words; at 0 it is the plain icon again. The tray comes and goes
 * with the Close button setting, so the count is kept here and given to each tray made. Each call is timed and logged
 * by name when slow, since a slow one holds every window and notification (BUG-83).
 */
export function createTrayBadge({ log, now }: { log: (message: string) => void; now?: () => number }): TrayBadge {
  let count = 0;
  let tray: TrayTarget | undefined;
  const look = (): TrayLook =>
    count > 0 ? { dot: true, tooltip: NEEDS_COPY.waiting(count) } : { dot: false, tooltip: TRAY_TOOLTIP };
  const apply = () => {
    if (!tray) return;
    const { drawDot, setIcon, setToolTip } = tray;
    const { dot, tooltip } = look();
    if (dot) timedSync(log, "Drawing the tray icon's dot", drawDot, now);
    timedSync(log, "Setting the tray icon", () => setIcon(dot), now);
    timedSync(log, "Setting the tray tooltip", () => setToolTip(tooltip), now);
  };
  return {
    show(next) {
      const valid = badgeCount(next);
      if (valid === count) return;
      count = valid;
      apply();
    },
    attach(next) {
      tray = next;
      if (count > 0) apply();
    },
  };
}
