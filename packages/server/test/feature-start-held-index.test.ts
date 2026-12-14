/**
 * BUG-67: a temporary index Windows still holds (an antivirus scan of a file git has just written, say) never keeps
 * Start from making the feature's branch and answering. Real git repository, scanner, review and start; the only fakes
 * are the clock and the file system's removal of that one index, held or refused as Windows would.
 */
import type * as FsPromises from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SLOW_MS } from "../src/slow-log.ts";
import { BRANCH, startFixture } from "./feature-start-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

/** How the next removal of a temporary card index goes: as the file system does it, held until let go, or refused. */
const removal = vi.hoisted(() => {
  /** A promise and what settles it. */
  class Gate {
    resolve: () => void = () => undefined;
    readonly promise = new Promise<void>((r) => {
      this.resolve = r;
    });
  }
  const state: { mode: "real" | "held" | "refused"; asked: Gate; release: Gate } = {
    mode: "real",
    asked: new Gate(),
    release: new Gate(),
  };
  return { Gate, ...state };
});

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>();
  const rm: typeof fs.rm = async (path, options) => {
    if (!String(path).includes("featra-card-") || removal.mode === "real") return fs.rm(path, options);
    removal.asked.resolve();
    if (removal.mode === "refused")
      throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${String(path)}'`), { code: "EBUSY" });
    await removal.release.promise;
    return fs.rm(path, options);
  };
  return { ...fs, default: { ...fs, rm }, rm };
});

withoutInheritedGitConfig();
const { f, s, branches, indexesLeft, approved } = startFixture();

afterEach(() => {
  removal.release.resolve();
  removal.mode = "real";
});

function hold(mode: "held" | "refused") {
  removal.mode = mode;
  removal.asked = new removal.Gate();
  removal.release = new removal.Gate();
}

describe("BUG-67: a temporary index Windows still holds doesn't hold up Start", () => {
  it("makes the branch and answers while the index's removal is still held, and the index goes once let go", async () => {
    const feature = await approved();
    hold("held");
    // The removal is let go only after Start answers: a Start that waits for it never does, and the test times out.
    await expect(s.starts.start(f.repo.main, feature, "user")).resolves.toEqual({ branch: BRANCH });
    await removal.asked.promise;
    expect(branches()).toEqual([BRANCH, "main"]);
    removal.release.resolve();
    removal.mode = "real";
    expect(await indexesLeft()).toEqual([]);
  });

  it("logs how long a Start waited behind other card writes, when that was slow", async () => {
    const feature = await approved();
    // Only the clock Start reads its wait from is faked: another card write holds the lane while it moves on.
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const other = new removal.Gate();
      const held = f.lane.exclusive(() => other.promise);
      const started = s.starts.start(f.repo.main, feature, "user");
      vi.advanceTimersByTime(SLOW_MS + 100);
      other.resolve();
      await held;
      await expect(started).resolves.toEqual({ branch: BRANCH });
    } finally {
      vi.useRealTimers();
    }
    expect(s.logged).toContainEqual(`Start ${feature}: waited ${SLOW_MS + 100} ms for other card writes`);
  });

  it("logs a step of a Start that was slow, such as reading the cards behind a queued scan", async () => {
    const feature = await approved();
    // Only the clock is faked: the first scan Start runs, a real one, takes longer than SLOW_MS by that clock.
    vi.useFakeTimers({ toFake: ["performance"] });
    const scan = f.scanner.scan.bind(f.scanner);
    const slow = vi.spyOn(f.scanner, "scan").mockImplementationOnce(async (dir) => {
      vi.advanceTimersByTime(SLOW_MS + 50);
      return scan(dir);
    });
    try {
      await expect(s.starts.start(f.repo.main, feature, "user")).resolves.toEqual({ branch: BRANCH });
    } finally {
      slow.mockRestore();
      vi.useRealTimers();
    }
    expect(s.logged).toContainEqual(`Start ${feature}: reading the cards took ${SLOW_MS + 50} ms`);
  });

  it("is started, not failed, when Windows never lets the index go", async () => {
    const feature = await approved();
    hold("refused");
    await expect(s.starts.start(f.repo.main, feature, "user")).resolves.toEqual({ branch: BRANCH });
    await removal.asked.promise;
    expect(branches()).toEqual([BRANCH, "main"]);
    removal.mode = "real";
  });
});
