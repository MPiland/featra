import { afterEach, describe, expect, it, vi } from "vitest";
import { openHeldWindow, windowHold } from "../src/test-hooks.ts";

/**
 * BUG-55: Playwright's Electron app is faked (the platform). Its "main process" is this test's own process, so the
 * app's real window hold (`windowHold`) and the harness's real release (`openHeldWindow`) meet in one `globalThis`.
 * The fake app opens its window by itself as soon as that hold settles, as the real one does; the harness only waits
 * for it, so a launch that drops the hold opens the window before tracing has started. Tracing finishes starting on a later turn of the event loop, as Playwright's does after its round trips.
 */
const fake = vi.hoisted(() => {
  const events: string[] = [];
  const app: { opened?: Promise<unknown> } = {};
  return { events, app };
});

// The Electron binary's path, which the fake launch never runs.
vi.mock("electron", () => ({ default: "electron" }));

vi.mock("@playwright/test", () => {
  const page = { getByRole: () => ({ waitFor: async () => {} }) };
  const tracing = {
    start: () => {
      fake.events.push("trace starting");
      return new Promise<void>((resolve) =>
        setImmediate(() => {
          fake.events.push("trace started");
          resolve();
        }),
      );
    },
    stop: async () => {},
  };
  const app = {
    context: () => ({ tracing }),
    once: () => app,
    close: async () => {},
    process: () => ({}),
    evaluate: async (fn: (electron: unknown) => unknown) => fn({}),
    firstWindow: async () => {
      await fake.app.opened;
      return page;
    },
  };
  return {
    test: { info: () => ({}) },
    _electron: {
      launch: async ({ env }: { env: Record<string, string> }) => {
        // The app starts here and opens its window on its own once its real hold settles: at once if it isn't held.
        fake.app.opened = windowHold(env).then(() => fake.events.push("window opened"));
        return app;
      },
    },
  };
});

afterEach(() => {
  fake.events.length = 0;
  delete globalThis.featraOpenWindow;
});

describe("an e2e launch's window and trace (BUG-55)", () => {
  it("opens the app's window only once its trace has started, so the window's page gets the DOM-snapshot script", async () => {
    const { launch } = await import("../e2e/app.ts");
    await launch("user-data");
    expect(fake.events).toEqual(["trace starting", "trace started", "window opened"]);
  });
});

describe("the app's window hold (BUG-55)", () => {
  const held = { FEATRA_E2E: "1", FEATRA_E2E_HOLD_WINDOW: "1" };

  it("opens the window when the test opens it after the app has held it", async () => {
    let opened = false;
    const hold = windowHold(held).then(() => (opened = true));
    await Promise.resolve();
    expect(opened).toBe(false);
    openHeldWindow();
    await hold;
    expect(opened).toBe(true);
  });

  it("opens the window at once when the test opened it before the app held it", async () => {
    openHeldWindow();
    await expect(windowHold(held)).resolves.toBeUndefined();
  });

  it("doesn't hold the window outside an e2e launch that asks for it", async () => {
    await expect(windowHold({ FEATRA_E2E: "1" })).resolves.toBeUndefined();
    await expect(windowHold({ FEATRA_E2E_HOLD_WINDOW: "1" })).resolves.toBeUndefined();
    expect(globalThis.featraOpenWindow).toBeUndefined();
  });
});
