import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { endApp, groupIn, shortProcess } from "../e2e/app-close.ts";

/**
 * How the e2e harness finds and ends a hung app's processes (BUG-84). The OS is faked: its `ps` output, and the calls
 * that end processes.
 */
describe("naming a hung app's processes (BUG-84)", () => {
  it("names an Electron process by its program and helper type", () => {
    const args =
      "/Users/runner/work/featra/featra/node_modules/.pnpm/electron@45.2.2/node_modules/electron/dist/Electron.app/Contents/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU) --type=gpu-process --user-data-dir=/var/folders/x";
    expect(shortProcess("61717", args)).toBe("61717 Electron Helper (GPU) --type=gpu-process");
    expect(shortProcess("61723", "<defunct>")).toBe("61723 <defunct>");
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
