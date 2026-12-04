import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

// Playwright is faked (the platform); the harness's real `traceUntilClosed` and `closeLeftRunning` run against it.
vi.mock("@playwright/test", () => ({
  test: { info: () => ({ status: "passed", expectedStatus: "passed", annotations: [], outputPath: (p: string) => p }) },
}));

const { closeLeftRunning, traceUntilClosed } = await import("../e2e/evidence.ts");

/**
 * Playwright 1.64.1's in-process ElectronApplication. Its `process()` looks the app up on the server side, which drops
 * it as soon as the process exits; the client's `close` event comes on a later turn of the event loop. In between,
 * `process()` throws as Playwright's does.
 */
function fakeApp() {
  const proc = Object.assign(new EventEmitter(), { exitCode: null as number | null, signalCode: null, kill() {} });
  const client = new EventEmitter();
  const closed = vi.fn<() => Promise<void>>(async () => {});
  let dropped = false;
  const app = Object.assign(client, {
    context: () => ({ tracing: { start: async () => {}, stop: async () => {} } }),
    windows: () => [],
    evaluate: async () => "",
    close: closed,
    process: () => {
      if (dropped) throw new TypeError("Cannot read properties of undefined (reading '_object')");
      return proc;
    },
  });
  const exit = () => {
    proc.exitCode = 0;
    dropped = true;
    setImmediate(() => client.emit("close"));
  };
  return { app, exit, closed };
}

type App = Parameters<typeof traceUntilClosed>[0];

describe("closing what a test left running (BUG-55)", () => {
  it("skips an app that exited before Playwright reported it closed", async () => {
    const { app, exit, closed } = fakeApp();
    await traceUntilClosed(app as unknown as App, "");
    exit();
    await expect(closeLeftRunning()).resolves.toBeUndefined();
    expect(closed).not.toHaveBeenCalled();
  });

  it("still closes an app that is running", async () => {
    const { app, closed } = fakeApp();
    await traceUntilClosed(app as unknown as App, "");
    await closeLeftRunning();
    expect(closed).toHaveBeenCalledOnce();
  });
});
