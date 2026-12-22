import { EventEmitter } from "node:events";
import { close as closeInspector, open as openInspector, url as inspectorUrl } from "node:inspector";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What the e2e harness looks into when an app doesn't close (BUG-84): its main process asked on a connection of the
 * harness's own once Playwright's has gone, its processes' states, and why its threads' stacks couldn't be read. The
 * inspector asked is this test process's own, a real Node inspector; Playwright and `ps` are faked.
 */
vi.mock("@playwright/test", () => ({ test: { info: () => ({}) } }));

const { askMain, MAIN_STATE } = await import("../e2e/evidence.ts");
const { askInspector } = await import("../e2e/inspector-probe.ts");
const { closeWithin, hungMessage, stacksError, statesIn } = await import("../e2e/app-close.ts");

let port = 0;
beforeAll(() => {
  openInspector(0, "127.0.0.1");
  port = Number(new URL(inspectorUrl() ?? "").port);
});
afterAll(() => {
  closeInspector();
  delete globalThis.featraTest;
});

/** Playwright's error once its close has dropped its connection to the app's main process. */
const dropped = new Error(
  "electronApplication.evaluate: Target page, context or browser has been closed\nBrowser logs:",
);
const playwrightGone = { evaluate: async () => Promise.reject(dropped) };

describe("asking a hung app's main process (BUG-84)", () => {
  it("asks through the app's inspector once Playwright's connection has closed, with how far its quit got", async () => {
    globalThis.featraTest = { quit: () => "before-quit +0 ms, window close +2 ms" } as never;

    const answer = await askMain(playwrightGone as never, Promise.resolve(port));

    expect(answer).toMatch(/; quit: before-quit \+0 ms, window close \+2 ms$/);
    expect(answer).not.toMatch(/^nothing;/); // this process's event loop has the inspector's socket at least
  });

  it("says the quit isn't known in a process without Featra's quit path", async () => {
    delete globalThis.featraTest;

    await expect(askInspector(port, MAIN_STATE)).resolves.toMatch(/; quit: not known$/);
  });

  it("hands on what the main process threw", async () => {
    await expect(askInspector(port, "(() => { throw new Error('no electron here'); })()")).rejects.toThrow(
      "Error: no electron here",
    );
  });

  it("keeps Playwright's error when the inspector's port isn't known, and adds the inspector's when it fails too", async () => {
    await expect(askMain(playwrightGone as never, Promise.resolve(undefined))).rejects.toBe(dropped);

    const closedPort = 1; // nothing listens there
    await expect(askMain(playwrightGone as never, Promise.resolve(closedPort))).rejects.toThrow(
      /^electronApplication\.evaluate: Target page, context or browser has been closed; through its inspector: fetch failed/,
    );
  });

  it("asks through Playwright while its connection is up", async () => {
    const asked = vi.fn<(expression: unknown) => Promise<string>>(async (expression) => `${expression === MAIN_STATE}`);

    await expect(askMain({ evaluate: asked } as never, Promise.resolve(port))).resolves.toBe("true");
  });
});

describe("a hung app's processes (BUG-84)", () => {
  it("reads each process's state and parent in the app's group, so an unreaped child shows as a zombie", () => {
    const ps = [
      " 9279  9001  9001 S    ",
      " 9280  9279  9280 Ss   ",
      " 9281  9280  9280 S    ",
      " 9284  9280  9280 Z    ",
      "  1     0     1 Ss   ",
    ].join("\n");

    expect(statesIn(ps, 9280)).toEqual(["9280 Ss, parent 9279", "9281 S, parent 9280", "9284 Z, parent 9280"]);
    expect(statesIn("", 9280)).toEqual([]);
  });

  it("says why the stacks couldn't be read: the tool timed out, or what it said", () => {
    expect(stacksError(Object.assign(new Error("spawnSync sample ETIMEDOUT"), { code: "ETIMEDOUT" }), "sample")).toBe(
      "sample didn't finish within 15 s",
    );
    const refused = Object.assign(new Error("Command failed: sample 9280"), {
      status: 1,
      stderr: "sample cannot examine process 9280 for unknown reasons\nmore\n",
    });
    expect(stacksError(refused, "sample")).toBe(
      "sample failed: sample cannot examine process 9280 for unknown reasons",
    );
    expect(stacksError(new Error("ENOENT: no such file or directory, scandir '/proc/9280/task'"), "/proc")).toBe(
      "/proc failed: ENOENT: no such file or directory, scandir '/proc/9280/task'",
    );
  });

  it("names, in its message, why the stacks are missing and the states of what is left of the app", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const proc = Object.assign(new EventEmitter(), { pid: 9280, exitCode: null, signalCode: null });
      const close = () => new Promise<void>((resolve) => proc.once("exit", () => resolve()));
      const held = ["9280 Electron", "9284 <defunct>"];
      const os = {
        group: () => held,
        stacks: vi.fn<() => string>(() => "sample didn't finish within 15 s"),
        states: vi.fn<(pgid: number) => string[]>(() => ["9280 Ss, parent 9279", "9284 Z, parent 9280"]),
        end: () => void proc.emit("exit", null, "SIGKILL"),
      };

      const closing = closeWithin(close, proc as never, {
        os,
        probe: async () => Promise.reject(new Error("Target closed")),
        stacksPath: "electron-1-stacks.txt",
      });
      await vi.advanceTimersByTimeAsync(15_000);
      const outcome = await closing;

      expect(os.states).toHaveBeenCalledExactlyOnceWith(9280);
      expect(outcome).toEqual({
        kind: "hung",
        exited: false,
        held,
        main: { error: "Error: Target closed" },
        noStacks: "sample didn't finish within 15 s",
        states: ["9280 Ss, parent 9279", "9284 Z, parent 9280"],
      });
      expect(hungMessage(outcome as never, "2026-12-22T01:55:26.584Z Server: Page connected")).toBe(
        "The app didn't close within 15 s, so it was ended: its process was still running; its log ends with \"2026-12-22T01:55:26.584Z Server: Page connected\"; asking its main process failed: Error: Target closed; its threads' stacks couldn't be read: sample didn't finish within 15 s. Still in its process group: 9280 Electron; 9284 <defunct>. Their states: 9280 Ss, parent 9279; 9284 Z, parent 9280.",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
