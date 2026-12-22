import { describe, expect, it } from "vitest";
import { createQuitPath } from "../src/quit-path.ts";

/** A fake clock, in ms. */
function clock() {
  let t = 1000;
  return { now: () => t, pass: (ms: number) => void (t += ms) };
}

/** BUG-84: how far a quit got, as an e2e run reads it from an app that doesn't close. The clock is faked. */
describe("the quit path", () => {
  it("says no quit was asked for before before-quit, and keeps no step from before it", () => {
    const path = createQuitPath(clock().now);
    path.step("window close");

    expect(path.describe()).toBe("not asked to quit");
  });

  it("names each step, timed from before-quit, and what the exit still waits on", async () => {
    const { now, pass } = clock();
    const path = createQuitPath(now);
    let flushLog!: () => void;
    const log = new Promise<void>((resolve) => {
      flushLog = resolve;
    });

    path.begin();
    pass(3);
    path.step("window close");
    pass(40);
    path.step("will-quit");
    const settings = path.waitFor("settings", Promise.resolve("saved"));
    const logged = path.waitFor("log", log);
    void path.waitFor("server", new Promise(() => {}));
    await expect(settings).resolves.toBe("saved");

    expect(path.describe()).toBe(
      "before-quit +0 ms, window close +3 ms, will-quit +43 ms, settings done +43 ms; waiting on: log, server",
    );

    pass(5);
    flushLog();
    await logged;
    expect(path.describe()).toBe(
      "before-quit +0 ms, window close +3 ms, will-quit +43 ms, settings done +43 ms, log done +48 ms; waiting on: server",
    );
  });

  it("counts a part that failed as settled, and hands its failure on", async () => {
    const path = createQuitPath(clock().now);
    path.begin();

    await expect(path.waitFor("ui state", Promise.reject(new Error("disk full")))).rejects.toThrow("disk full");

    expect(path.describe()).toBe("before-quit +0 ms, ui state done +0 ms");
  });

  it("starts once: a second before-quit (a quit asked again) is a step, timed from the first", () => {
    const { now, pass } = clock();
    const path = createQuitPath(now);
    path.begin();
    pass(10);
    path.begin();

    expect(path.describe()).toBe("before-quit +0 ms, before-quit again +10 ms");
  });
});
