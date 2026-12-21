import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as KeptLogs from "../e2e/kept-logs.ts";

/**
 * The e2e harness's close of an app (BUG-84, BUG-47). Playwright is faked (the platform): its ElectronApplication,
 * whose close asks the app to quit and then waits for its process to close, without a time limit. The harness's real
 * `traceUntilClosed`, its `close` and `closeLeftRunning` run against it, on a real profile folder and output folder.
 */
const info = { status: "passed", expectedStatus: "passed", annotations: [] as { type: string }[], outputDir: "" };
vi.mock("@playwright/test", () => ({
  test: { info: () => ({ ...info, outputPath: (p: string) => join(info.outputDir, p) }) },
}));
vi.mock("../e2e/kept-logs.ts", async (real) => ({
  ...(await real<typeof KeptLogs>()),
  logFolders: (outputDir: string, n: number) => [join(outputDir, `electron-${n}-logs`)],
}));

const { closeLeftRunning, keptFiles, traceUntilClosed, waitingOn } = await import("../e2e/evidence.ts");
const { closeWithin, endApp, groupIn, hungMessage, shortProcess } = await import("../e2e/app-close.ts");
type App = Parameters<typeof traceUntilClosed>[0];

let profile = "";
let output = "";
const mainLog = () => join(profile, "logs", "main.log");

beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "featra-close-profile-"));
  output = await mkdtemp(join(tmpdir(), "featra-close-output-"));
  info.outputDir = output;
  info.annotations = [];
  await mkdir(join(profile, "logs"));
  await writeFile(mainLog(), "2026-12-21T16:39:51.443Z Server: Page connected\n");
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(profile, { recursive: true, force: true });
  await rm(output, { recursive: true, force: true });
});

type Quit = "exits" | "hangs" | "exits-unreported";

/**
 * Playwright's app. `quit` is what its close meets: an app that exits, one whose quit never ends (the process stays),
 * or one that exits while Playwright's close never returns (something still holds its output). Its close writes
 * "Quitting" to the log as the app's quit does. Its `process()` throws once the process has exited, as Playwright's
 * does (BUG-55).
 */
function fakeApp(quit: Quit) {
  const proc = Object.assign(new EventEmitter(), {
    pid: undefined,
    exitCode: null as number | null,
    signalCode: null as string | null,
    kill: vi.fn<(signal: string) => void>((signal) => {
      proc.signalCode = signal;
      proc.emit("exit", null, signal);
    }),
  });
  const client = new EventEmitter();
  const traced = vi.fn<(o: { path: string }) => Promise<void>>(async () => {});
  let asked!: () => void;
  const closeAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  const exit = () => {
    proc.exitCode = 0;
    proc.emit("exit", 0, null);
    setImmediate(() => client.emit("close"));
  };
  const close = vi.fn<() => Promise<void>>(async () => {
    await appendFile(mainLog(), "2026-12-21T16:39:56.000Z Quitting\n");
    asked();
    if (quit === "exits") return exit();
    if (quit === "exits-unreported") {
      exit();
      await new Promise<never>(() => {});
    }
    // The quit never ends: Playwright's close returns once the process is ended.
    await new Promise((resolve) => proc.once("exit", resolve));
  });
  const app = Object.assign(client, {
    context: () => ({ tracing: { start: async () => {}, stop: traced } }),
    windows: () => [],
    // What the main process answers when asked what it waits on (`waitingOn`): a file request that never ends.
    evaluate: async () => "FSReqCallback ×1",
    close,
    process: () => {
      if (proc.exitCode !== null) throw new TypeError("Cannot read properties of undefined (reading '_object')");
      return proc;
    },
  });
  return { app: app as unknown as App, proc, close, closeAsked, traced, exit };
}

/** A main process that never answers. */
const unanswered = () => new Promise<string>(() => {});

/** Lets 15 s and then 5 s pass once the quit was asked, and settles the harness's close of the app (`closing`). */
async function afterTimeouts(closing: Promise<void>, closeAsked: Promise<void>) {
  const settled = closing.then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  await closeAsked;
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.advanceTimersByTimeAsync(5_000);
  return settled;
}

describe("a spec's close of its app (BUG-84)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("fails, and ends the app, when the app doesn't exit within 15 s, saying where its quit stuck", async () => {
    const { app, proc, closeAsked } = fakeApp("hangs");
    await traceUntilClosed(app, profile);

    const result = await afterTimeouts(app.close(), closeAsked);

    expect(result.ok).toBe(false);
    expect(String(result.ok ? "" : result.error)).toBe(
      'Error: The app didn\'t close within 15 s, so it was ended: its process was still running; its log ends with "2026-12-21T16:39:56.000Z Quitting"; its main process answered, waiting on: FSReqCallback ×1.',
    );
    expect(proc.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
  });

  it("keeps the app's log as it was after the close, so it shows how far the quit got", async () => {
    const { app, closeAsked } = fakeApp("hangs");
    await traceUntilClosed(app, profile);

    await afterTimeouts(app.close(), closeAsked);

    const kept = keptFiles(info.annotations).filter((f) => f.endsWith("main.log"));
    expect(kept).toHaveLength(1);
    expect(await readFile(kept[0] ?? "", "utf8")).toMatch(/Server: Page connected\n.*Quitting\n$/);
  });

  it("says it was Playwright's side when the app exited but Playwright's close never returned", async () => {
    const { app, proc, closeAsked } = fakeApp("exits-unreported");
    await traceUntilClosed(app, profile);

    const result = await afterTimeouts(app.close(), closeAsked);

    expect(String(result.ok ? "" : result.error)).toContain(
      "its process had exited, but Playwright's close was still waiting for its output to close",
    );
    expect(proc.kill).not.toHaveBeenCalled();
  });

  it("names what is still in the app's process group, and ends it, when the app exited but its close never came", async () => {
    vi.useRealTimers();
    const { proc } = fakeApp("exits");
    proc.exitCode = 0;
    const held = ["4243 Electron Helper (GPU) --type=gpu-process"];
    let release!: () => void;
    const close = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const os = {
      group: vi.fn<(pid: number) => string[]>(() => held),
      stacks: vi.fn<(pid: number, path: string) => boolean>(() => true),
      end: vi.fn<(p: unknown, h: readonly string[]) => void>(() => release()),
    };

    const outcome = await closeWithin(close, Object.assign(proc, { pid: 4242 }) as never, { ms: 10, os });

    expect(outcome).toEqual({ kind: "hung", exited: true, held });
    expect(os.group).toHaveBeenCalledExactlyOnceWith(4242);
    expect(os.stacks).not.toHaveBeenCalled(); // nothing is left of the app's own process to read
    expect(os.end).toHaveBeenCalledExactlyOnceWith(proc, held);
    expect(hungMessage(outcome as never, "2026-12-21T18:01:40.000Z Quitting", 15_000)).toBe(
      "The app didn't close within 15 s, so it was ended: its process had exited, but Playwright's close was still waiting for its output to close; its log ends with \"2026-12-21T18:01:40.000Z Quitting\". Still in its process group: 4243 Electron Helper (GPU) --type=gpu-process.",
    );
  });

  it("asks a still-running app's main process what it waits on, keeps its threads' stacks, then ends it", async () => {
    const { proc } = fakeApp("hangs");
    Object.assign(proc, { pid: 4242 });
    const close = () =>
      new Promise<void>((resolve) => {
        proc.once("exit", () => resolve());
      });
    const os = {
      group: () => [],
      stacks: vi.fn<(pid: number, path: string) => boolean>(() => true),
      end: vi.fn<(p: unknown, h: readonly string[]) => void>(() => proc.kill("SIGKILL")),
    };
    const stacksPath = join(output, "electron-1-stacks.txt");

    const closing = closeWithin(close, proc as never, { os, probe: unanswered, stacksPath });
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.advanceTimersByTimeAsync(3_000);
    const outcome = await closing;

    expect(outcome).toEqual({ kind: "hung", exited: false, held: [], main: undefined, stacks: stacksPath });
    expect(os.stacks).toHaveBeenCalledExactlyOnceWith(4242, stacksPath);
    expect(os.end).toHaveBeenCalledOnce();
    expect(hungMessage(outcome as never, "2026-12-21T18:45:10.449Z Server: Page connected")).toBe(
      "The app didn't close within 15 s, so it was ended: its process was still running; its log ends with \"2026-12-21T18:45:10.449Z Server: Page connected\"; its main process didn't answer within 3 s.",
    );
    const failedAsk = { exited: false, held: [], main: { error: "Error: Target closed" } };
    expect(hungMessage(failedAsk, undefined)).toBe(
      "The app didn't close within 15 s, so it was ended: its process was still running; it kept no log; asking its main process failed: Error: Target closed.",
    );
  });

  it("names an Electron process by its program and helper type", () => {
    const args =
      "/Users/runner/work/featra/featra/node_modules/.pnpm/electron@45.2.2/node_modules/electron/dist/Electron.app/Contents/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU) --type=gpu-process --user-data-dir=/var/folders/x";
    expect(shortProcess("61717", args)).toBe("61717 Electron Helper (GPU) --type=gpu-process");
    expect(shortProcess("61723", "<defunct>")).toBe("61723 <defunct>");
  });

  it("tells what a process's event loop is waiting on, by kind", () => {
    const timer = setTimeout(() => {}, 60_000);
    try {
      expect(waitingOn()).toMatch(/(^|, )Timeout ×\d+(, |$)/);
    } finally {
      clearTimeout(timer);
    }
  });

  it("closes an app that exits, without waiting on a timer or ending it", async () => {
    const { app, proc } = fakeApp("exits");
    await traceUntilClosed(app, profile);

    // No timer is advanced: a close that waited on one would never settle here.
    await expect(app.close()).resolves.toBeUndefined();
    expect(proc.kill).not.toHaveBeenCalled();
  });

  it("names the processes of the app's process group, and only them, from ps", () => {
    const ps = [
      "    1     1 /sbin/launchd",
      " 4242  4242 /x/Electron.app/Contents/MacOS/Electron --inspect=0 --remote-debugging-port=0 /x/apps/desktop",
      " 4243  4242 /x/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU) --type=gpu-process --enable-x",
      " 4244  4300 /x/Electron Helper.app/Contents/MacOS/Electron Helper --type=utility",
      "42420 42420 /usr/bin/other",
      "",
    ].join("\n");
    expect(groupIn(ps, 4242)).toEqual(["4242 Electron", "4243 Electron Helper (GPU) --type=gpu-process"]);
    expect(groupIn(ps, 1)).toEqual(["1 launchd"]);
    expect(groupIn("", 4242)).toEqual([]);
  });
});

/** The app's process: running, or gone (its pid may since be another process's). */
const appProc = (exited: boolean) =>
  Object.assign(new EventEmitter(), {
    pid: 4242,
    exitCode: exited ? 0 : null,
    signalCode: null,
    kill: vi.fn<(signal: string) => void>(),
  });
const killer = (platform: string) => ({
  platform,
  taskkill: vi.fn<(pid: number) => void>(),
  killGroup: vi.fn<(pgid: number) => void>(),
});
describe("ending a hung app (BUG-84)", () => {
  const held = ["4243 Electron Helper (GPU) --type=gpu-process"];

  it("ends a running app's process tree on Windows, and its process group elsewhere", () => {
    const win = killer("win32");
    endApp(appProc(false) as never, [], win);
    expect(win.taskkill).toHaveBeenCalledExactlyOnceWith(4242);
    const mac = killer("darwin");
    endApp(appProc(false) as never, [], mac);
    expect(mac.killGroup).toHaveBeenCalledExactlyOnceWith(4242);
  });

  it("never ends a pid whose app process is gone, unless its group still holds processes", () => {
    for (const platform of ["win32", "darwin", "linux"]) {
      const os = killer(platform);
      const proc = appProc(true);
      endApp(proc as never, [], os);
      expect(os.taskkill).not.toHaveBeenCalled();
      expect(os.killGroup).not.toHaveBeenCalled();
      expect(proc.kill).not.toHaveBeenCalled();
    }
    const win = killer("win32");
    endApp(appProc(true) as never, held, win);
    expect(win.taskkill).not.toHaveBeenCalled();
    const linux = killer("linux");
    endApp(appProc(true) as never, held, linux);
    expect(linux.killGroup).toHaveBeenCalledExactlyOnceWith(4242);
  });

  it("falls back to the app's own process when its group can't be ended", () => {
    const os = killer("linux");
    os.killGroup.mockImplementation(() => {
      throw new Error("EPERM");
    });
    const proc = appProc(false);
    endApp(proc as never, [], os);
    expect(proc.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
  });
});

describe("closing what a test left running", () => {
  it("fails teardown, and ends the app, when an app left running doesn't close (BUG-84)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { app, proc, closeAsked } = fakeApp("hangs");
    await traceUntilClosed(app, profile);

    const result = await afterTimeouts(closeLeftRunning(), closeAsked);

    expect(String(result.ok ? "" : result.error)).toMatch(
      /^Error: The app didn't close within 15 s, so it was ended: its process was still running/,
    );
    expect(proc.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
  });

  it("waits for a spec's close still hung when the test timed out, and fails with its message (BUG-84)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { app, proc, close, closeAsked } = fakeApp("hangs");
    await traceUntilClosed(app, profile);
    const spec = app.close().catch(() => undefined); // the test timed out while this waited

    const result = await afterTimeouts(closeLeftRunning(), closeAsked);
    await spec;

    expect(String(result.ok ? "" : result.error)).toMatch(
      /^Error: The app didn't close within 15 s, so it was ended: its process was still running/,
    );
    expect(close).toHaveBeenCalledOnce();
    expect(proc.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
  });

  it("skips an app that exited on its own, and still saves the evidence of one left running (BUG-47)", async () => {
    const gone = fakeApp("exits");
    const left = fakeApp("exits");
    await traceUntilClosed(gone.app, profile);
    await traceUntilClosed(left.app, profile);
    gone.exit(); // File > Exit: the app ends itself, and Playwright drops it before it reports it closed

    await expect(closeLeftRunning()).resolves.toBeUndefined();

    expect(gone.close).not.toHaveBeenCalled();
    expect(gone.traced).not.toHaveBeenCalled();
    expect(left.close).toHaveBeenCalledOnce();
    const [trace = "", log = ""] = keptFiles(info.annotations);
    expect(left.traced).toHaveBeenCalledExactlyOnceWith({ path: trace });
    expect([trace, log]).toEqual([
      expect.stringMatching(/electron-(\d+)\.zip$/),
      expect.stringMatching(/electron-\d+-logs[\\/]main\.log$/),
    ]);
    expect(await readFile(log, "utf8")).toContain("Quitting");
  });
});
