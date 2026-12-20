import { NEEDS_COPY } from "@featra/client/bridge";
import { SLOW_MS } from "@featra/server/slow-log";
import { describe, expect, it } from "vitest";
import { createTrayBadge, TRAY_TOOLTIP, type TrayLook, type TrayTarget } from "../src/tray-badge.ts";

/**
 * STORY-67 AC5: the tray icon shows when agents are waiting, with the count in its tooltip, over the real rules. Only
 * the tray is fake: it records each look it is given (the icon, then the tooltip).
 */
function recordingTray(looks: TrayLook[]): TrayTarget {
  let dot = false;
  return {
    drawDot: () => {},
    setIcon: (next) => void (dot = next),
    setToolTip: (tooltip) => void looks.push({ dot, tooltip }),
  };
}

function trayWithBadge() {
  const badge = createTrayBadge({ log: () => {} });
  const looks: TrayLook[] = [];
  badge.attach(recordingTray(looks));
  return { badge, looks };
}

const waiting = (n: number): TrayLook => ({ dot: true, tooltip: NEEDS_COPY.waiting(n) });
const plain: TrayLook = { dot: false, tooltip: TRAY_TOOLTIP };

describe("AC5: the tray icon shows when agents are waiting, and its tooltip says how many", () => {
  it("puts the dot on the icon and the count in the tooltip", () => {
    const { badge, looks } = trayWithBadge();
    badge.show(1);
    badge.show(2);
    expect(looks).toEqual([waiting(1), waiting(2)]);
    expect(looks[1]?.tooltip).toBe("2 agents waiting");
  });

  it("returns to the plain icon at 0", () => {
    const { badge, looks } = trayWithBadge();
    badge.show(3);
    badge.show(0);
    expect(looks).toEqual([waiting(3), plain]);
    expect(TRAY_TOOLTIP).toBe("Featra");
  });

  it("sets the tray only when the count changes, and not at all for 0 at the start", () => {
    const { badge, looks } = trayWithBadge();
    badge.show(0);
    badge.show(2);
    badge.show(2);
    expect(looks).toEqual([waiting(2)]);
  });

  it("takes a count that isn't a whole number above 0 as none", () => {
    const { badge, looks } = trayWithBadge();
    badge.show(2);
    badge.show(-1);
    badge.show(1.5);
    badge.show(Number.NaN);
    expect(looks).toEqual([waiting(2), plain]);
  });

  it("gives a tray made later the current count, and a new plain tray nothing", () => {
    const badge = createTrayBadge({ log: () => {} });
    badge.show(2);
    const later: TrayLook[] = [];
    badge.attach(recordingTray(later));
    expect(later).toEqual([waiting(2)]);
    badge.show(0);
    const plainTray: TrayLook[] = [];
    badge.attach(recordingTray(plainTray));
    expect(plainTray).toEqual([]);
  });

  it("leaves a removed tray alone", () => {
    const { badge, looks } = trayWithBadge();
    badge.attach(undefined);
    badge.show(1);
    expect(looks).toEqual([]);
  });
});

/** A tray whose `slow` call takes `ms` on the faked clock; the others take no time. */
function slowTray(slow: keyof TrayTarget, ms: () => number) {
  let t = 0;
  const logs: string[] = [];
  const badge = createTrayBadge({ log: (m) => logs.push(m), now: () => t });
  const take = (call: keyof TrayTarget) => () => void (call === slow && (t += ms()));
  badge.attach({ drawDot: take("drawDot"), setIcon: take("setIcon"), setToolTip: take("setToolTip") });
  return { badge, logs };
}

/** BUG-83: each tray call is an OS call or image work on main's one thread; a slow one is logged by its own name. */
describe("BUG-83: a tray call that holds the app is logged by name", () => {
  it("names setting the icon when it took SLOW_MS or more, and logs nothing when quicker", () => {
    let ms = SLOW_MS + 3000;
    const { badge, logs } = slowTray("setIcon", () => ms);
    badge.show(1);
    ms = SLOW_MS - 1;
    badge.show(0);
    expect(logs).toEqual([`Setting the tray icon took ${SLOW_MS + 3000} ms`]);
  });

  it("names drawing the dot and setting the tooltip apart from setting the icon", () => {
    const dot = slowTray("drawDot", () => SLOW_MS);
    dot.badge.show(1);
    expect(dot.logs).toEqual([`Drawing the tray icon's dot took ${SLOW_MS} ms`]);
    const tip = slowTray("setToolTip", () => SLOW_MS);
    tip.badge.show(1);
    expect(tip.logs).toEqual([`Setting the tray tooltip took ${SLOW_MS} ms`]);
  });
});
