import { describe, expect, it } from "vitest";
import { NO_TRAY_REASON } from "@featra/client/bridge";
import { closeToTraySupport, createLifecycle, onWslg, TRAY_NOTICE, type LifecycleOptions } from "../src/lifecycle.ts";
import { deferred, FakeWindow, settled } from "./fake-window.ts";

function setup(over: Partial<LifecycleOptions> = {}) {
  const log = { notices: [] as string[], remembered: 0, exits: 0 };
  const lc = createLifecycle({
    platform: "win32",
    closeToTray: true,
    trayAvailable: true,
    noticeShown: false,
    notify: (m) => void log.notices.push(m),
    rememberNotice: () => void log.remembered++,
    exit: () => void log.exits++,
    ...over,
  });
  const win = new FakeWindow();
  lc.manage(win);
  return { lc, win, log };
}

describe("AC6: close to tray", () => {
  it("close hides the window instead of quitting", () => {
    const { win, log, lc } = setup();
    expect(win.tryClose()).toBe("kept");
    expect(win.visible).toBe(false);
    expect(log.exits).toBe(0);
    expect(lc.usesTray).toBe(true);
  });

  it("shows the tray notice on the first close only, and remembers it", () => {
    const { win, log } = setup();
    win.tryClose();
    win.show();
    win.tryClose();
    expect(log.notices).toEqual([TRAY_NOTICE]);
    expect(TRAY_NOTICE).toBe("Featra is still running in the system tray");
    expect(log.remembered).toBe(1);
  });

  it("does not show the notice again when an earlier run already showed it", () => {
    const { win, log } = setup({ noticeShown: true });
    win.tryClose();
    expect(log.notices).toEqual([]);
    expect(log.remembered).toBe(0);
  });

  it("the tray's Show Featra restores, shows and focuses the window", () => {
    const { lc, win } = setup();
    win.tryClose();
    win.minimized = true;
    const items = lc.trayMenu(win);
    expect(items.map((i) => i.label)).toEqual(["Show Featra", "Exit"]);
    items[0]!.click();
    expect(win).toMatchObject({ visible: true, minimized: false, focused: true });
  });

  it("Exit (menu or tray) exits, and the window then closes for real", () => {
    const { lc, win, log } = setup();
    lc.trayMenu(win)[1]!.click();
    expect(log.exits).toBe(1);
    expect(lc.quitting).toBe(true);
    expect(win.tryClose()).toBe("closed");

    const menu = setup();
    menu.lc.quit(); // File > Exit goes through the same call
    expect(menu.log.exits).toBe(1);
    expect(menu.win.tryClose()).toBe("closed");
  });

  it("any other quit (OS shutdown, Cmd+Q) is not caught by close-to-tray", () => {
    const { lc, win, log } = setup();
    lc.onBeforeQuit();
    expect(win.tryClose()).toBe("closed");
    expect(log.notices).toEqual([]);
  });

  it("with the flag off, close closes the window and there is no tray", () => {
    const { lc, win, log } = setup({ closeToTray: false });
    expect(lc.usesTray).toBe(false);
    expect(win.tryClose()).toBe("closed");
    expect(log.notices).toEqual([]);
  });

  it("macOS: close hides the window, no tray icon and no tray notice; reveal (Dock click) brings it back", () => {
    const { lc, win, log } = setup({ platform: "darwin" });
    expect(lc.usesTray).toBe(false);
    expect(win.tryClose()).toBe("kept");
    expect(win.visible).toBe(false);
    expect(log.notices).toEqual([]);
    lc.reveal(win);
    expect(win).toMatchObject({ visible: true, focused: true });
  });

  it.each(["darwin", "win32", "linux"])(
    "with the Close button set to Quit, closing the last window quits on %s, macOS too (STORY-63)",
    (platform) => {
      const { lc, win, log } = setup({ platform, closeToTray: false });
      expect(win.tryClose()).toBe("closed");
      lc.allWindowsClosed(); // Electron's window-all-closed, once the last window has closed
      expect(log.exits).toBe(1);
    },
  );
});

describe("AC7: Linux", () => {
  it("Linux with a tray: close hides to the tray, with the notice, and the tray has Show Featra and Exit", () => {
    const { lc, win, log } = setup({ platform: "linux" });
    expect(lc.usesTray).toBe(true);
    expect(win.tryClose()).toBe("kept");
    expect(log.notices).toEqual([TRAY_NOTICE]);
    // Linux trays often ignore clicks, so the right-click menu must be able to restore and exit on its own.
    const [show, exit] = lc.trayMenu(win);
    expect([show!.label, exit!.label]).toEqual(["Show Featra", "Exit"]);
    show!.click();
    expect(win).toMatchObject({ visible: true, focused: true });
    exit!.click();
    expect(log.exits).toBe(1);
  });

  it("Linux without a tray (stock GNOME): close quits instead of hiding, and no tray icon or notice", () => {
    const { lc, win, log } = setup({ platform: "linux", trayAvailable: false });
    expect(lc.usesTray).toBe(false);
    expect(lc.closeHides).toBe(false);
    expect(win.tryClose()).toBe("closed");
    expect(log.notices).toEqual([]);
  });
});

describe("BUG-4: reveal under WSLg", () => {
  it("knows WSLg by the distro WSL names, on Linux only", () => {
    expect(onWslg("linux", { WSL_DISTRO_NAME: "Ubuntu" })).toBe(true);
    expect(onWslg("linux", {})).toBe(false);
    expect(onWslg("linux", { WSL_DISTRO_NAME: "" })).toBe(false);
    expect(onWslg("win32", { WSL_DISTRO_NAME: "Ubuntu" })).toBe(false);
  });

  it("a shown window (behind another app, or minimised on the Windows side) is hidden and shown afresh, then focused", () => {
    const { lc, win } = setup({ platform: "linux", remapOnReveal: true });
    lc.reveal(win);
    expect(win.calls).toEqual(["hide", "show", "focus"]);
    expect(win).toMatchObject({ visible: true, focused: true });
  });

  it("a hidden window is just shown and focused, as everywhere", () => {
    const { lc, win } = setup({ platform: "linux", remapOnReveal: true });
    win.tryClose();
    win.calls = [];
    lc.reveal(win);
    expect(win.calls).toEqual(["show", "focus"]);
  });

  it("elsewhere a shown window is never hidden: reveal restores, shows and focuses it", () => {
    const { lc, win } = setup({ platform: "linux" });
    win.minimized = true;
    lc.reveal(win);
    expect(win.calls).toEqual(["restore", "show", "focus"]);
  });
});

describe("STORY-20 AC6: the Close button setting applies without a restart", () => {
  it("switching to Quit makes the next close quit, with no tray icon; switching back hides again", () => {
    const { lc, win, log } = setup();
    lc.setCloseToTray(false);
    expect(lc.closeHides).toBe(false);
    expect(lc.usesTray).toBe(false);
    expect(win.tryClose()).toBe("closed");
    expect(log.notices).toEqual([]);

    win.show();
    lc.setCloseToTray(true);
    expect(lc.usesTray).toBe(true);
    expect(win.tryClose()).toBe("kept");
    expect(win.visible).toBe(false);
    expect(log.notices).toEqual([TRAY_NOTICE]);
  });

  it("starting with Quit stored: close quits until the setting is switched to keep running", () => {
    const { lc, win } = setup({ closeToTray: false });
    expect(lc.usesTray).toBe(false);
    expect(win.tryClose()).toBe("closed");
    win.show();
    lc.setCloseToTray(true);
    expect(win.tryClose()).toBe("kept");
  });

  it("Linux without a tray: close always quits whatever the setting, and Settings shows why", () => {
    const { lc, win } = setup({ platform: "linux", trayAvailable: false });
    lc.setCloseToTray(true);
    expect(lc.canCloseToTray).toBe(false);
    expect(win.tryClose()).toBe("closed");
    expect(closeToTraySupport(lc, "linux")).toEqual({ available: false, reason: NO_TRAY_REASON });
  });

  it("offers the tray on Windows and Linux with one, and the Dock on macOS", () => {
    expect(closeToTraySupport(setup().lc, "win32")).toEqual({ available: true, place: "tray" });
    expect(closeToTraySupport(setup({ platform: "linux" }).lc, "linux")).toEqual({ available: true, place: "tray" });
    const mac = setup({ platform: "darwin", trayAvailable: false }).lc;
    expect(closeToTraySupport(mac, "darwin")).toEqual({ available: true, place: "dock" });
    mac.setCloseToTray(false);
    expect(mac.closeHides).toBe(false);
  });
});

describe("BUG-86: a close while app settings are being saved", () => {
  it("waits for the last of two saves, then follows the choice they left", async () => {
    const { lc, win } = setup({ platform: "darwin" });
    const first = deferred();
    const second = deferred();
    lc.holdCloseUntil(first.promise);
    lc.holdCloseUntil(second.promise);
    expect(win.tryClose()).toBe("kept");
    first.resolve();
    await settled();
    expect(win.calls).toEqual([]);
    lc.setCloseToTray(false);
    second.resolve();
    await settled();
    expect(win.calls).toEqual(["close"]);
    expect(win.destroyed).toBe(true);
  });

  it("a close after the save has settled is not held", async () => {
    const { lc, win } = setup({ platform: "darwin", closeToTray: false });
    const save = deferred();
    lc.holdCloseUntil(save.promise);
    save.resolve();
    await settled();
    expect(win.tryClose()).toBe("closed");
    expect(win.calls).toEqual([]);
  });

  it("a window destroyed while its close is held is not closed again", async () => {
    const { lc, win } = setup({ platform: "darwin", closeToTray: false });
    const save = deferred();
    lc.holdCloseUntil(save.promise);
    expect(win.tryClose()).toBe("kept");
    win.destroyed = true;
    save.resolve();
    await settled();
    expect(win.calls).toEqual([]);
  });

  it("two closes during one save are tried again once", async () => {
    const { lc, win } = setup({ platform: "darwin" });
    const save = deferred();
    lc.holdCloseUntil(save.promise);
    expect(win.tryClose()).toBe("kept");
    expect(win.tryClose()).toBe("kept");
    save.resolve();
    await settled();
    expect(win.calls).toEqual(["close", "hide"]);
  });

  it("a close during a later save is held and tried again too", async () => {
    const { lc, win } = setup({ platform: "darwin" });
    const first = deferred();
    lc.holdCloseUntil(first.promise);
    expect(win.tryClose()).toBe("kept");
    first.resolve();
    await settled();
    expect(win.calls).toEqual(["close", "hide"]);
    win.show();
    const second = deferred();
    lc.holdCloseUntil(second.promise);
    expect(win.tryClose()).toBe("kept");
    second.resolve();
    await settled();
    expect(win.calls).toEqual(["close", "hide", "show", "close", "hide"]);
  });
});
