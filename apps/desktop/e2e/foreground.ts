import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { onWslg } from "../src/lifecycle.ts";
import { POWERSHELL_FILE, watchHelper } from "./helper-process.ts";
import { finderInFront, mac } from "./mac.ts";

/**
 * The OS foreground window, for the e2e harness only (BUG-2 and BUG-3, see decisions.md).
 *
 * Windows lets a process take the foreground only if it got the user's last input, or was granted the right by the
 * process that did. A real tray click, tray-menu choice or Start-menu launch carries that grant; the harness fakes
 * those events from outside, so it must also fake the grant. Otherwise `focus()` is refused whenever the person at the
 * desktop has typed or clicked in another app in the last `ForegroundLockTimeout` (200 s by default).
 *
 * On Windows the calls go to one long-lived PowerShell per test worker (`user32-helper.ps1`), which compiles its
 * user32 bindings once and then answers in milliseconds, fast enough for `expect.poll`. No native npm dependency, and
 * nothing here ships in the app.
 */

/** How long one helper answer may take; the first includes PowerShell's start and compile. */
const ANSWER_TIMEOUT_MS = 15_000;

interface Helper {
  ask: (command: string) => Promise<string>;
  stop: () => void;
}

let helper: Helper | undefined;

/**
 * WSLg: Featra's windows are Windows windows too (msrdc.exe draws them), so the harness asks Windows what is in front,
 * through WSL's interop, the same way it does on Windows.
 */
export const wslg = onWslg(process.platform, process.env);

/** Windows PowerShell, and a script path it can open: under WSLg, by their Windows paths. */
function powershell(script: string): [string, string] {
  const path = fileURLToPath(new URL(script, import.meta.url));
  if (!wslg) return ["powershell.exe", path];
  const windowsPath = execFileSync("wslpath", ["-w", path], { encoding: "utf8" }).trim();
  return ["/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", windowsPath];
}

interface Waiting {
  resolve: (line: string) => void;
  reject: (e: Error) => void;
}

function startHelper(): Helper {
  const [exe, script] = powershell("user32-helper.ps1");
  // stderr is kept, not passed through: a helper that fails says how far it got (helper-process.ts).
  const child = spawn(exe, [...POWERSHELL_FILE, script], { stdio: ["pipe", "pipe", "pipe"] });
  const watched = watchHelper("the user32 helper", child);
  // The helper ends when its stdin closes; this also covers a worker that exits without cleaning up.
  process.once("exit", () => child.kill());
  const answers: Waiting[] = [];
  let failure: Error | undefined;
  let stopping = false;
  const fail = (e: Error) => {
    if (failure) return;
    failure = e;
    for (const waiting of answers.splice(0)) waiting.reject(e);
    if (helper === self) helper = undefined;
  };
  child.once("error", (e) => fail(new Error("Could not start the user32 helper (PowerShell)", { cause: e })));
  // On close, not exit: by then all of its stderr is in.
  child.once("close", () => {
    if (!stopping) fail(new Error(`The user32 helper ${watched.state()}`));
  });
  // An answer that doesn't come stops the helper, failing with what it said and was doing; the next call starts another.
  const timedOut = (command: string) => {
    if (stopping || failure) return;
    stopping = true;
    if (helper === self) helper = undefined;
    void watched.failure(`The user32 helper didn't answer "${command}" in ${ANSWER_TIMEOUT_MS} ms`).then(fail);
  };
  const lines = createInterface({ input: child.stdout });
  // The first line is "ready", once the bindings are compiled; it answers the implicit first wait below.
  const ready = waitFor(answers, "ready", timedOut);
  // A ready that comes after the helper timed out is ignored below, so it isn't logged as answered either.
  lines.once("line", () => {
    if (!stopping) watched.answered();
  });
  lines.on("line", (line) => {
    if (!stopping) answers.shift()?.resolve(line);
  });
  const ask = async (command: string): Promise<string> => {
    await ready;
    if (failure) throw failure;
    const answer = waitFor(answers, command, timedOut);
    child.stdin.write(`${command}\n`);
    return answer;
  };
  const self: Helper = { ask, stop: () => child.stdin.end() };
  return self;
}

function waitFor(answers: Waiting[], command: string, timedOut: (command: string) => void) {
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => timedOut(command), ANSWER_TIMEOUT_MS);
    answers.push({
      resolve: (line) => {
        clearTimeout(timer);
        resolve(line);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
  });
}

const user32 = (command: string) => (helper ??= startHelper()).ask(command);

/** Ends this process's user32 helper, so a runner process (global setup) can exit. */
export function stopHelper() {
  helper?.stop();
  helper = undefined;
}

/**
 * Grants process `pid` the right to take the foreground, as a real click on its tray icon or menu would. Windows
 * only: elsewhere there is no foreground lock to get past, so it does nothing.
 */
export async function grantForeground(pid: number): Promise<void> {
  if (process.platform !== "win32") return;
  const granted = await user32(`grant ${pid}`);
  if (granted !== "True") {
    throw new Error(
      `Could not grant process ${pid} the foreground (AllowSetForegroundWindow). ${await whyNoForeground()}`,
    );
  }
}

/** What the harness's faked input runs into on the Windows desktop (the helper's `desktop` answer). */
export interface DesktopState {
  /** The desktop that gets input: "Default", or "Winlogon" while the screen is locked or a UAC prompt is up. */
  inputDesktop: string;
  /** Integrity levels: 8192 Medium, 12288 High (elevated), 16384 System; -1 unreadable. */
  ownIntegrity: number;
  foreground: { pid: number; integrity: number; name: string };
  msSinceInput: number;
}

export function parseDesktopState(answer: string): DesktopState {
  const [inputDesktop = "?", own, pid, integrity, idle, ...name] = answer.split(" ");
  return {
    inputDesktop,
    ownIntegrity: Number(own),
    foreground: { pid: Number(pid), integrity: Number(integrity), name: name.join(" ") },
    msSinceInput: Number(idle),
  };
}

const LEVELS: Record<number, string> = { 4096: "Low", 8192: "Medium", 12288: "High", 16384: "System" };
const level = (n: number) => LEVELS[n] ?? (n < 0 ? "unknown" : String(n));

/**
 * What stops the harness's input from counting, if it is something the harness can see: Windows sends no input to
 * another desktop (lock screen, UAC prompt), and drops input injected towards a window of higher integrity (UIPI),
 * so a grant can't be passed on while an elevated window is in front.
 */
export function desktopBlocker(s: DesktopState): string | undefined {
  if (s.inputDesktop !== "Default") {
    return `the input desktop is "${s.inputDesktop}", not "Default": the screen is locked or a Windows prompt (UAC) is up`;
  }
  const front = `${s.foreground.name || "a window"} (pid ${s.foreground.pid})`;
  if (s.foreground.integrity > s.ownIntegrity) {
    return (
      `${front} is in front at ${level(s.foreground.integrity)} integrity, above the harness's ` +
      `${level(s.ownIntegrity)}: Windows ignores the harness's input while it is in front`
    );
  }
  // The harness can read the integrity of any process of its own user, elevated ones included. One it can't read runs
  // as another account or is protected: a SYSTEM process's window (GameInputSvc's, seen in BUG-4) blocks input alike.
  if (s.foreground.pid !== 0 && s.foreground.integrity < 0) {
    return (
      `${front} is in front and its integrity can't be read: it runs as another account (SYSTEM) or is protected, ` +
      `and Windows ignores the harness's input while it is in front`
    );
  }
  return undefined;
}

export const describeDesktop = (s: DesktopState) =>
  `In front: ${s.foreground.name || "?"} (pid ${s.foreground.pid}, ${level(s.foreground.integrity)} integrity); ` +
  `harness ${level(s.ownIntegrity)} integrity; input desktop ${s.inputDesktop}; last input ${s.msSinceInput} ms ago.`;

/** Reads the Windows desktop (Windows and WSLg). */
export const desktopState = async () => parseDesktopState(await user32("desktop"));

/** For a failure message: the blocker the harness can see, or that it sees none, and what is in front. */
async function whyNoForeground(): Promise<string> {
  try {
    const s = await desktopState();
    const blocker = desktopBlocker(s);
    return blocker
      ? `Blocked: ${blocker}. ${describeDesktop(s)}`
      : `No blocker the harness can see. ${describeDesktop(s)}`;
  } catch (e) {
    return `The desktop couldn't be read: ${(e as Error).message}`;
  }
}

/**
 * The OS foreground window's handle as a number: the HWND on Windows, the window manager's `_NET_ACTIVE_WINDOW` on
 * X11. Undefined when no window is active.
 */
export async function foregroundWindow(): Promise<bigint | undefined> {
  if (process.platform === "win32") {
    const hwnd = BigInt(await user32("foreground"));
    return hwnd === 0n ? undefined : hwnd;
  }
  const out = execFileSync("xprop", ["-root", "_NET_ACTIVE_WINDOW"], { encoding: "utf8" });
  const id = /window id # (0x[0-9a-f]+)/i.exec(out)?.[1];
  return id === undefined ? undefined : BigInt(id);
}

/**
 * WSLg only: the Windows foreground window, which is what the user sees in front. The X server's active window can
 * be Featra's while Windows shows another app, or shows Featra's window minimised (BUG-4).
 */
export async function windowsForegroundWindow(): Promise<{ process: string; minimized: boolean; title: string }> {
  const [process, minimized, ...title] = (await user32("window")).split(" ");
  return { process: process ?? "", minimized: minimized === "True", title: title.join(" ") };
}

/**
 * Puts a stand-in for someone working in another app in front (`busy-user.ps1`): a small window that keeps getting
 * input, so Windows' foreground lock is on for Featra, as it is while a person types elsewhere. Focus tests start one
 * so they prove focus under the lock on every run, not only when someone happens to be using the desktop. Under WSLg
 * the same window puts a Windows app in front of Featra's, which `focus()` alone can't get past there (BUG-4).
 * Resolves once that window is the foreground window; `dispose` closes it. On macOS, Finder is put in front instead,
 * so a check that Featra came to the front proves it did (`finderInFront`). Elsewhere (xvfb) it does nothing.
 */
export async function busyUserInFront(): Promise<{ dispose: () => void }> {
  if (mac) {
    await finderInFront();
    return { dispose: () => {} };
  }
  if (process.platform !== "win32" && !wslg) return { dispose: () => {} };
  const [exe, script] = powershell("busy-user.ps1");
  // Under WSLg this process has no Windows pid; the helper's PowerShell lives as long as the test worker.
  const parent = wslg ? await user32("pid") : String(process.pid);
  const child: ChildProcess = spawn(exe, [...POWERSHELL_FILE, script, "-ParentPid", parent], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const watched = watchHelper("the busy-user window", child);
  let windowsPid: string | undefined;
  // A test that times out never reaches its own dispose: the window then goes with the test worker, not seconds later
  // when it notices its parent is gone.
  const onExit = () => child.kill();
  process.once("exit", onExit);
  const dispose = () => {
    process.off("exit", onExit);
    child.kill();
    // Killing WSL's interop stand-in doesn't end the Windows process: ask Windows to.
    if (wslg && windowsPid !== undefined) void user32(`stop ${windowsPid}`).catch(() => {});
  };
  try {
    const hwnd = await new Promise<bigint>((resolve, reject) => {
      // Not opening in time stops it, failing with what it said and was doing (helper-process.ts).
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        void watched.failure("The busy-user window didn't open in 15 s").then(reject);
      }, 15_000);
      child.once("close", () => {
        if (!late) reject(new Error(`The busy-user window ${watched.state()}`));
      });
      createInterface({ input: child.stdout! }).once("line", (line) => {
        // Too late: it is being stopped and its failure reported, so it must not open as if in time.
        if (late) return;
        clearTimeout(timer);
        watched.answered();
        const [, handle, pid] = line.split(" ");
        windowsPid = pid;
        resolve(BigInt(handle ?? "0"));
      });
    });
    const inFront = async () => (wslg ? BigInt(await user32("foreground")) : await foregroundWindow());
    const deadline = Date.now() + 5_000;
    while ((await inFront()) !== hwnd) {
      if (Date.now() > deadline) {
        throw new Error(`The busy-user window didn't come to the front in 5 s. ${await whyNoForeground()}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return { dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}
