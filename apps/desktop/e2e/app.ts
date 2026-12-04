import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import electronPath from "electron";
import { foregroundWindow, grantForeground, windowsForegroundWindow, wslg } from "./foreground.ts";
import { activateAsMacOs, mac, macFrontmostPid } from "./mac.ts";
import { openHeldWindow } from "../src/test-hooks.ts";
import { traceUntilClosed } from "./evidence.ts";

// No trailing separator: on Windows a trailing backslash escapes the closing quote of the argument.
const appDir = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));

/** A temporary userData folder: the only storage the app sees. Fakes the platform's storage location. */
export async function tempUserData(): Promise<{ dir: string; dispose: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "featra-e2e-"));
  return { dir, dispose: () => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) }; // Electron helpers can hold files briefly after exit
}

/** A temporary project folder holding `.featra/config.yaml` with `config`: the project Featra opens. */
export async function tempProject(
  config: string,
): Promise<{ dir: string; config: string; dispose: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "featra-project-"));
  await mkdir(join(dir, ".featra"));
  const file = join(dir, ".featra", "config.yaml");
  await writeFile(file, config, "utf8");
  return {
    dir,
    config: file,
    dispose: () => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }),
  };
}

/**
 * Launches the built app (run `pnpm --filter @featra/desktop build` first; `test:e2e` does). `switches` are Chromium's
 * command-line switches, such as a proxy setting the platform would give it.
 */
export const launch = (userDataDir: string, extraEnv: Record<string, string> = {}, switches: string[] = []) =>
  launchExecutable(electronPath as unknown as string, [appDir, ...switches], userDataDir, extraEnv);

/**
 * Launches Featra from `executablePath`: Electron on the app folder, or an installed Featra (STORY-64), and waits for
 * its window. The app's evidence is kept if the test fails.
 */
export async function launchExecutable(
  executablePath: string,
  args: string[],
  userDataDir: string,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  // No project unless a test gives one: Featra would otherwise find this repo's own .featra from the working folder.
  const env = {
    ...process.env,
    FEATRA_USER_DATA_DIR: userDataDir,
    FEATRA_E2E: "1",
    FEATRA_PROJECT_DIR: "",
    ...extraEnv,
  } as Record<string, string>;
  delete env.FEATRA_CLIENT_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  // The app holds its window until its trace has started, so the window's page gets the DOM snapshots (BUG-55).
  const app = await electron.launch({ executablePath, args, env: { ...env, FEATRA_E2E_HOLD_WINDOW: "1" } });
  await traceUntilClosed(app, userDataDir);
  await app.evaluate(openHeldWindow);
  const page = await app.firstWindow();
  await page.getByRole("banner").waitFor();
  return { app, page };
}

/**
 * The main process's test hooks (set when FEATRA_E2E=1): recorded notices and the real tray. `app.evaluate` runs
 * its function inside the main process, so each helper reads them from there.
 */
interface TestHooks {
  notices: string[];
  shownInFolder: string[];
  openedExternal: string[];
  openedFiles: { how: "open" | "show"; file: string }[];
  previews: { url: string; title: string }[];
  copied: string[];
  dictation: string[];
  folderPicks: string[];
  folderDialogs: string[];
  filePicks: string[][];
  fileDialogs: number;
  notifications: { title: string; body: string; click: () => void }[];
  focused: boolean | null;
  tray?: { emit: (event: string) => void; isDestroyed: () => boolean };
  trayMenu?: { items: { label: string; click: () => void }[] };
}
type MainGlobal = typeof globalThis & { featraTest: TestHooks };

export const windowVisible = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false);
export const windowFocused = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFocused() ?? false);
/**
 * Whether the window is the OS foreground window, the one the user sees in front and types into. `windowFocused` is
 * Chromium's own view, which can say true while another app is in front (BUG-2), so tests about focus check both.
 * Where the window manager doesn't track an active window (xvfb), there is no OS answer and Chromium's is used.
 * Under WSLg the X server's answer isn't enough either: Windows shows the window, so Windows must have it in front,
 * not minimised (BUG-4). There it is msrdc.exe's window titled "<title> (<distro>)".
 */
export async function windowInForeground(app: ElectronApplication): Promise<boolean> {
  // macOS: Featra is the frontmost app and its window is the key window.
  if (mac) return macFrontmostPid() === (await mainPid(app)) && (await windowFocused(app));
  if (!windowManagerSupports("_NET_ACTIVE_WINDOW")) return windowFocused(app);
  const win = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    const buf = w?.getNativeWindowHandle();
    if (w === undefined || buf === undefined) return undefined;
    const handle = (buf.length >= 8 ? buf.readBigUInt64LE() : BigInt(buf.readUInt32LE())).toString();
    return { handle, title: w.getTitle() };
  });
  if (win === undefined || (await foregroundWindow()) !== BigInt(win.handle)) return false;
  if (!wslg) return true;
  const front = await windowsForegroundWindow();
  return (
    front.process === "msrdc" && !front.minimized && front.title === `${win.title} (${process.env.WSL_DISTRO_NAME})`
  );
}
/** Featra's main process, which owns its windows. */
const mainPid = (app: ElectronApplication) => app.evaluate(() => process.pid);
/** What the OS close button and Alt+F4 do to a frameless window: Electron's `BrowserWindow.close()`. */
export const closeFromOs = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
export const notices = (app: ElectronApplication) => app.evaluate(() => (globalThis as MainGlobal).featraTest.notices);
/** Files Help > Troubleshooting > Show Logs asked the OS to show in File Explorer. */
export const shownInFolder = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.shownInFolder);
/** Links Featra asked the OS browser to open (a PR chip's link). */
export const openedExternal = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.openedExternal);
/** Evidence copies Featra gave the OS to open, or to show in their folder (STORY-72). */
export const openedFiles = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.openedFiles);
/** The Preview windows Featra opened (STORY-25): the dev server's URL and the window's title. */
export const previews = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.previews);
/** Text Featra put on the clipboard (a request's Copy on a command). */
export const copiedText = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.copied);
/** The actions Featra sent the OS to start its dictation (STORY-85), recorded instead of sent. */
export const dictationSent = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.dictation);
/** Queues the folders the next folder dialogs return (Playwright can't drive the OS picker); then they cancel. */
export const queueFolderPicks = (app: ElectronApplication, ...dirs: string[]) =>
  app.evaluate((_e, picks) => {
    (globalThis as MainGlobal).featraTest.folderPicks.push(...picks);
  }, dirs);
/** Titles of the folder dialogs Featra opened. */
export const folderDialogs = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.folderDialogs);
/** Queues the files the next file dialog returns (STORY-84: + in the composer); after the queue, it is cancelled. */
export const queueFilePicks = (app: ElectronApplication, ...files: string[]) =>
  app.evaluate((_e, picks) => {
    (globalThis as MainGlobal).featraTest.filePicks.push(picks);
  }, files);
/** How many file dialogs Featra opened. */
export const fileDialogs = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.fileDialogs);
export const trayExists = (app: ElectronApplication) =>
  app.evaluate(() => {
    const tray = (globalThis as MainGlobal).featraTest.tray;
    return tray !== undefined && !tray.isDestroyed();
  });
/**
 * What a left-click on the tray icon does: the OS lets Featra take the foreground (faked: see foreground.ts), then
 * Electron emits `click` on the real Tray.
 */
export async function clickTray(app: ElectronApplication) {
  await grantForeground(await mainPid(app));
  await app.evaluate(() => {
    (globalThis as MainGlobal).featraTest.tray!.emit("click");
  });
}
/**
 * What a click on Featra's Dock icon does on macOS: the OS activates the app (faked: see `activateAsMacOs`), and
 * Electron emits `activate` on it with whether any window is visible. Playwright can't click the Dock, so the test
 * emits that event, and Featra's own handler (main.ts) runs as it would.
 */
export async function clickDock(app: ElectronApplication) {
  await activateAsMacOs(app);
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const visible = BrowserWindow.getAllWindows().some((w) => w.isVisible());
    electronApp.emit("activate", { preventDefault: () => undefined }, visible);
  });
}
/** How the user brings back the hidden window: the tray icon, or the Dock icon on macOS, which has no tray. */
export const showFromTrayOrDock = (app: ElectronApplication) => (mac ? clickDock(app) : clickTray(app));
/**
 * The window's close button: the title bar's own on Windows and Linux; on macOS the red traffic light, which is
 * native, so Playwright can't click it. It calls the same `BrowserWindow.close()` as `closeFromOs`.
 */
export async function clickCloseButton(app: ElectronApplication, page: Page) {
  if (mac) await closeFromOs(app);
  else await page.getByRole("banner").getByRole("button", { name: "Close window" }).click();
}
/** The notice the first close to the tray shows. macOS shows none: a closed app staying in the Dock is the norm there. */
export const CLOSE_NOTICES: readonly string[] = mac ? [] : ["Featra is still running in the system tray"];
export const trayMenuLabels = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.trayMenu!.items.map((i) => i.label));
/**
 * Chooses an item from the real tray context menu (the right-click menu). The user's click lands in Featra's own menu,
 * which lets Featra take the foreground (faked: see foreground.ts).
 */
export async function chooseTrayItem(app: ElectronApplication, label: string) {
  await grantForeground(await mainPid(app));
  await app.evaluate((_e, wanted) => {
    (globalThis as MainGlobal).featraTest.trayMenu!.items.find((i) => i.label === wanted)!.click();
  }, label);
}
/**
 * Whether the desktop's window manager reports minimised windows. Windows always does. On X11, minimising is a
 * request to the window manager, and Electron only sees it happen if `_NET_SUPPORTED` lists `_NET_WM_STATE_HIDDEN`:
 * WSLg's doesn't, and xvfb has no window manager at all. There Electron always calls the window unminimised, even a
 * framed one, though under WSLg the window is minimised on the Windows side (BUG-4).
 */
export const windowManagerCanMinimize = () => windowManagerSupports("_NET_WM_STATE_HIDDEN");

/** Likewise for maximising (`_NET_WM_STATE_MAXIMIZED_VERT`): WSLg's window manager can; xvfb, with none, can't. */
export const windowManagerCanMaximize = () => windowManagerSupports("_NET_WM_STATE_MAXIMIZED_VERT");

function windowManagerSupports(atom: string): boolean {
  if (process.platform !== "linux") return true;
  try {
    return execFileSync("xprop", ["-root", "_NET_SUPPORTED"], { encoding: "utf8" }).includes(atom);
  } catch {
    return false;
  }
}

/** Records the window's `minimize()` calls: the request Featra makes of the window manager. */
export const recordMinimize = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const g = globalThis as { minimizeCalls?: number };
    g.minimizeCalls = 0;
    const real = win.minimize.bind(win);
    win.minimize = () => {
      g.minimizeCalls!++;
      real();
    };
  });
export const minimizeCalls = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as { minimizeCalls?: number }).minimizeCalls ?? 0);

/** Resolves with the exit code once the app's process has exited. */
export const exited = (app: ElectronApplication) =>
  new Promise<number | null>((resolve) => {
    const proc = app.process();
    if (proc.exitCode !== null) return resolve(proc.exitCode);
    proc.once("exit", (code) => resolve(code));
  });

/**
 * Starts Featra a second time on the same profile, as the Start menu would; resolves when that process ends. A Start
 * menu launch is the foreground process, and hands `running` the right to take the foreground along with the
 * command line (Chromium's single-instance lock does that); the harness launches from the background, so it fakes the
 * grant (see foreground.ts). On macOS, opening a running app again activates it (faked: see `activateAsMacOs`).
 */
export async function launchAgain(userDataDir: string, running: ElectronApplication): Promise<number | null> {
  if (mac) await activateAsMacOs(running);
  await grantForeground(await mainPid(running));
  const child = startFromSource({ FEATRA_USER_DATA_DIR: userDataDir, FEATRA_E2E: "1", FEATRA_PROJECT_DIR: "" });
  return new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code));
  });
}

/** Starts Featra from source (Electron on the built app folder) with `extraEnv`, outside Playwright. */
export function startFromSource(extraEnv: Record<string, string>) {
  const env = { ...process.env, ...extraEnv } as Record<string, string>;
  delete env.FEATRA_CLIENT_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(electronPath as unknown as string, [appDir], { env, stdio: "ignore" });
}

/** The desktop notifications Featra showed (STORY-7): what each said. */
export const notificationsShown = (app: ElectronApplication) =>
  app.evaluate(() =>
    (globalThis as MainGlobal).featraTest.notifications.map((n) => ({ title: n.title, body: n.body })),
  );
/** Says whether Featra counts as the focused app, which a test can't make the desktop decide. */
export const setFocused = (app: ElectronApplication, focused: boolean) =>
  app.evaluate((_e, value) => {
    (globalThis as MainGlobal).featraTest.focused = value;
  }, focused);
/** Clicks the newest notification, as a user would. */
export const clickLastNotification = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as MainGlobal).featraTest.notifications.at(-1)!.click());
