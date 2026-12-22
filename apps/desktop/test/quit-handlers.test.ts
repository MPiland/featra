import { describe, expect, it, vi } from "vitest";
import { createQuitHandlers, type QuitParts } from "../src/quit-handlers.ts";
import { createQuitPath } from "../src/quit-path.ts";

/** A clock that stands still: every step reads +0 ms, so only the order is checked. */
const still = () => 0;

/** Main's quit with the real quit path; only the server, the stores, the log and the exit are faked. */
function quit(over: Partial<QuitParts> = {}) {
  const path = createQuitPath(still);
  const logged: string[] = [];
  const exit = vi.fn<(code: number) => void>();
  const handlers = createQuitHandlers({
    path,
    stopServer: () => Promise.resolve(),
    stopStalls: () => {},
    log: { info: (message) => void logged.push(message), flush: () => Promise.resolve() },
    flushes: () => ({ "ui state": Promise.resolve() }),
    exit,
    ...over,
  });
  return { path, logged, exit, handlers };
}

const lifecycle = { onBeforeQuit: () => {} };
const event = () => ({ preventDefault: vi.fn<() => void>() });

/** BUG-84: an app that doesn't close says which call of its quit it stopped in. */
describe("main's quit", () => {
  it("notes the quit's start before anything else, and each call of before-quit as it returns", () => {
    const { path, logged, handlers } = quit();

    handlers.beforeQuit(lifecycle);

    expect(path.describe()).toBe(
      "before-quit +0 ms, lifecycle +0 ms, server stop asked +0 ms, stalls stopped +0 ms, logged +0 ms",
    );
    expect(logged).toEqual(["Quitting"]);
  });

  it("says which call a before-quit that threw stopped in", () => {
    const { path, handlers } = quit({
      stopServer: () => {
        throw new Error("channel closed");
      },
    });

    expect(() => handlers.beforeQuit(lifecycle)).toThrow("channel closed");

    expect(path.describe()).toBe("before-quit +0 ms, lifecycle +0 ms");
  });

  it("logs Quitting once when the quit is asked again", () => {
    const { path, logged, handlers } = quit();

    handlers.beforeQuit(lifecycle);
    handlers.beforeQuit(lifecycle);

    expect(logged).toEqual(["Quitting"]);
    expect(path.describe()).toBe(
      "before-quit +0 ms, lifecycle +0 ms, server stop asked +0 ms, stalls stopped +0 ms, logged +0 ms, " +
        "before-quit again +0 ms, lifecycle +0 ms, server stop asked +0 ms, stalls stopped +0 ms, logged +0 ms",
    );
  });

  it("holds will-quit until the writes and the server's stop have landed, then exits once", async () => {
    let stopped!: () => void;
    const server = new Promise<void>((resolve) => {
      stopped = resolve;
    });
    let exited!: () => void;
    const done = new Promise<void>((resolve) => {
      exited = resolve;
    });
    const exit = vi.fn<(code: number) => void>(() => exited());
    const { path, handlers } = quit({ stopServer: () => server, exit });
    handlers.beforeQuit(lifecycle);
    const first = event();
    const again = event();

    handlers.willQuit(first);
    handlers.willQuit(again);
    await Promise.resolve();

    expect(first.preventDefault).toHaveBeenCalled();
    expect(again.preventDefault).toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
    expect(path.describe()).toMatch(/will-quit \+0 ms, will-quit again \+0 ms, .*; waiting on: server$/);

    stopped();
    await done;
    expect(exit.mock.calls).toEqual([[0]]);
    expect(path.describe()).toMatch(/server done \+0 ms, exit \+0 ms$/);
  });
});
