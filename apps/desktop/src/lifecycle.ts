/**
 * What closing, reopening and quitting the window do. Kept free of Electron imports: main.ts hands in the real
 * window, tray and notification, and tests hand in fakes of those OS surfaces.
 */

import { NO_TRAY_REASON, type AppSettings, type CloseToTraySupport } from "@featra/client/bridge";

/** Whether the Close button setting keeps Featra running (in the tray, or the Dock on macOS) instead of quitting. */
export const closesToTray = (settings: Pick<AppSettings, "closeButton">) => settings.closeButton === "tray";

export const TRAY_NOTICE = "Featra is still running in the system tray";

/** The parts of a BrowserWindow the lifecycle uses. */
export interface ManagedWindow {
  on: (event: "close", listener: (e: { preventDefault: () => void }) => void) => unknown;
  hide: () => void;
  show: () => void;
  focus: () => void;
  restore: () => void;
  close: () => void;
  isMinimized: () => boolean;
  isVisible: () => boolean;
  isDestroyed: () => boolean;
}

/**
 * Whether Featra runs under WSLg (Linux GUI apps on Windows). There each window is also a Windows window, drawn by
 * msrdc.exe, and only showing a hidden window brings it to the front on Windows (BUG-4).
 */
export const onWslg = (platform: string, env: Record<string, string | undefined>) =>
  platform === "linux" && Boolean(env.WSL_DISTRO_NAME);

export interface LifecycleOptions {
  platform: string;
  /**
   * Close hides the window and the app keeps running (agent sessions carry on): Settings > General > Close button,
   * "Minimize to tray". Off: closing the last window quits. `setCloseToTray` changes it while running.
   */
  closeToTray: boolean;
  /**
   * Whether the desktop shows tray icons (see tray-support.ts). Without one (stock GNOME) a hidden window could not be
   * brought back, so close quits instead. Ignored on macOS, where the Dock reopens the window.
   */
  trayAvailable: boolean;
  /** Whether the one-time tray notice was already shown in an earlier run. */
  noticeShown: boolean;
  /** Shows an OS notification. */
  notify: (message: string) => void;
  /** Remembers that the notice was shown. */
  rememberNotice: () => void;
  /** Exits the app (Electron's `app.quit`). */
  exit: () => void;
  /**
   * Reveal hides a shown window before showing it again (WSLg, see `onWslg`). There `focus()` doesn't bring a shown
   * window in front of a Windows app, and a minimised window stays minimised on the Windows side while Electron
   * reports it shown and not minimised; only a fresh show brings it back.
   */
  remapOnReveal?: boolean;
}

export interface TrayMenuItem {
  label: string;
  click: () => void;
}

export interface Lifecycle {
  /**
   * A tray icon is shown on Windows, and on Linux when it has a tray, while close keeps the app running; macOS keeps
   * the app in the Dock instead.
   */
  readonly usesTray: boolean;
  /** Whether close can keep the app running at all: false on a Linux desktop without a tray. */
  readonly canCloseToTray: boolean;
  /** Close hides the window (to the tray or the Dock) instead of quitting. */
  readonly closeHides: boolean;
  readonly quitting: boolean;
  /** Takes over the window's close button and Alt+F4. */
  manage: (win: ManagedWindow) => void;
  /** Shows, un-minimises and focuses the window: tray click, Dock click, second launch. */
  reveal: (win: ManagedWindow) => void;
  /** Quits for real (File > Exit, the tray's Exit). */
  quit: () => void;
  /** The Close button setting changed: applies to the next close, no restart needed. */
  setCloseToTray: (on: boolean) => void;
  /**
   * App settings are being saved (BUG-86). Any save holds a close, since a Close button change in it applies only once
   * it is saved: a close before `saved` settles waits for it, then follows the choice the save left, the one just
   * picked or, on a failed save, the one still stored.
   */
  holdCloseUntil: (saved: Promise<unknown>) => void;
  /** Electron's `before-quit`: any quit (Cmd+Q, OS shutdown, `app.quit`) closes windows for real from here on. */
  onBeforeQuit: () => void;
  /**
   * Electron's window-all-closed, reached only when close didn't hide the window (the Close button is set to Quit,
   * or close can't hide): quits on every platform. macOS too, against its custom of staying open with no window,
   * since the user chose Quit and the Dock icon would otherwise stay with nothing to show (STORY-63).
   */
  allWindowsClosed: () => void;
  trayMenu: (win: ManagedWindow) => TrayMenuItem[];
}

export function createLifecycle(o: LifecycleOptions): Lifecycle {
  let quitting = false;
  let noticeShown = o.noticeShown;
  let closeToTray = o.closeToTray;
  /** Settles once the app settings being saved have been applied, or have failed (see `holdCloseUntil`). */
  let held: Promise<void> | undefined;
  const mac = o.platform === "darwin";
  const canCloseToTray = mac || o.trayAvailable;

  const lifecycle: Lifecycle = {
    get usesTray() {
      return closeToTray && !mac && o.trayAvailable;
    },
    get closeHides() {
      return closeToTray && canCloseToTray;
    },
    canCloseToTray,
    get quitting() {
      return quitting;
    },
    manage(win) {
      /** A held close is tried again once, however many closes came while it was held. */
      let retrying = false;
      win.on("close", (e) => {
        if (quitting) return;
        if (held) {
          e.preventDefault();
          if (retrying) return;
          retrying = true;
          void held.then(() => {
            retrying = false;
            if (!quitting && !win.isDestroyed()) win.close();
          });
          return;
        }
        if (!lifecycle.closeHides) return;
        e.preventDefault();
        win.hide();
        if (lifecycle.usesTray && !noticeShown) {
          noticeShown = true;
          o.notify(TRAY_NOTICE);
          o.rememberNotice();
        }
      });
    },
    reveal(win) {
      if (o.remapOnReveal && win.isVisible()) win.hide();
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
    quit() {
      quitting = true;
      o.exit();
    },
    setCloseToTray(on) {
      closeToTray = on;
    },
    holdCloseUntil(saved) {
      const release = () => {
        if (held === hold) held = undefined;
      };
      const hold = saved.then(release, release);
      held = hold;
    },
    onBeforeQuit() {
      quitting = true;
    },
    allWindowsClosed() {
      o.exit();
    },
    trayMenu: (win) => [
      { label: "Show Featra", click: () => lifecycle.reveal(win) },
      { label: "Exit", click: () => lifecycle.quit() },
    ],
  };
  return lifecycle;
}

/** What Settings > General may offer for the close button on this desktop. */
export function closeToTraySupport(lifecycle: Pick<Lifecycle, "canCloseToTray">, platform: string): CloseToTraySupport {
  if (!lifecycle.canCloseToTray) return { available: false, reason: NO_TRAY_REASON };
  return { available: true, place: platform === "darwin" ? "dock" : "tray" };
}
