import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorkWatches, type WatchFolder } from "../src/work-watch.ts";
import { createScanner, type Scanner } from "../src/work-scan.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";
import { untimedLog } from "./untimed-log.ts";
import { countedGit } from "./counted-git.ts";
import { until } from "./until.ts";

/**
 * Every file watcher a watch opens is closed when the watch ends (BUG-6). On Windows an open watcher keeps its folder
 * from being deleted. Only `fs.watch` is faked, so the test can send a closed watcher's late event and error itself.
 */
interface FakeWatcher {
  path: string;
  recursive: boolean;
  closed: boolean;
  emitter: EventEmitter;
  hear: (type: string, name: string | null) => void;
}

const made: FakeWatcher[] = [];
const fakeWatch = ((path: string, options: { recursive?: boolean }, hear: FakeWatcher["hear"]) => {
  const emitter = new EventEmitter();
  const fake: FakeWatcher = { path, recursive: Boolean(options.recursive), closed: false, emitter, hear };
  made.push(fake);
  return Object.assign(emitter, {
    close: () => {
      fake.closed = true;
    },
  }) as unknown as FSWatcher;
}) as unknown as WatchFolder;

const scanner = createScanner(createRepoGit());
const logged: string[] = [];
let repo: CardRepo;

beforeAll(async () => {
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "draft"));
  repo.commit(repo.main, "plan");
  // Git has a folder of worktrees to watch only once there is one.
  repo.worktree("other", "other");
});

afterAll(async () => {
  await scanner.close();
  await repo.dispose();
});

describe("watch handles", () => {
  it("keeps a newer watcher when a closed one sends a late event and error, and closes every watcher at the end", async () => {
    const watches = createWorkWatches(scanner, untimedLog(logged), fakeWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    const featra = join(repo.main, ".featra");
    const open = () => made.filter((w) => w.path === featra && w.recursive && !w.closed);
    const old = open()[0];
    expect(old).toBeDefined();

    // Windows names a deleted watched folder by its own absolute path: the watch closes that watcher and rescans,
    // and the rescan watches the folder again.
    old?.hear("rename", featra);
    expect(old?.closed).toBe(true);
    await until(() => open().length === 1);
    const newer = open()[0];

    // The closed watcher's error arrives late.
    old?.emitter.emit("error", new Error("EPERM"));
    stop();
    expect(newer?.closed).toBe(true);
    expect(made.filter((w) => !w.closed)).toEqual([]);
    watches.close();
    expect(logged).toEqual([]);
  });

  it("runs no scan queued on a watch after it closes, so the scanner's index can be deleted at once", async () => {
    const other = await cardRepo();
    await other.write(other.main, card("FEAT-1", "feature", null, "draft"));
    other.commit(other.main, "plan");
    const own = createScanner(createRepoGit());
    const watches = createWorkWatches(own, untimedLog(logged), fakeWatch);
    await watches.watch(other.main, () => {});
    // One scan in flight and one queued behind it when the watch closes.
    const scans = [watches.scan(other.main), watches.scan(other.main)];
    watches.close();
    await own.close();
    await Promise.allSettled(scans);
    // No retries: on Windows an index left open makes this EBUSY.
    await expect(rm(other.root, { recursive: true, force: true })).resolves.toBeUndefined();
    expect(logged).toEqual([]);
  });

  it("asks git again for an event on a git target that comes without a file name", async () => {
    const { git, calls } = countedGit();
    const own = createScanner(git);
    const watches = createWorkWatches(own, untimedLog(logged), fakeWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const common = join(repo.main, ".git");
      const worktrees = made.find((w) => w.path === join(common, "worktrees") && !w.closed);
      calls.length = 0;
      // Node doesn't promise a name; without one the event can't be ruled out (BUG-6).
      worktrees?.hear("rename", null);
      await until(() => calls.includes("worktrees"));
    } finally {
      stop();
      watches.close();
      await own.close();
    }
    expect(logged).toEqual([]);
  });

  it("starts git's watchers before the first scan reads git, so the rescan after it doesn't ask git again (BUG-44)", async () => {
    const { git, calls } = countedGit();
    const own = createScanner(git);
    // Where recursive watchers don't share one stream (Windows, Linux).
    const watches = createWorkWatches(own, untimedLog(logged), fakeWatch, false);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      calls.length = 0;
      // The first scan started the `.featra` watchers after it read the cards, so a rescan follows it (BUG-12).
      await watches.scan(repo.main);
      expect(calls).toEqual([]);
    } finally {
      stop();
      watches.close();
      await own.close();
    }
    expect(logged).toEqual([]);
  });

  it("asks git again after a scan starts a recursive watcher where recursive watchers share one stream (macOS)", async () => {
    const other = await cardRepo();
    await other.write(other.main, card("FEAT-1", "feature", null, "draft"));
    other.commit(other.main, "plan");
    const real = createScanner(createRepoGit());
    let committed = false;
    const own: Scanner = {
      ...real,
      async scan(...args) {
        const scan = await real.scan(...args);
        // A commit lands after the first scan read git and before its `.featra` watcher starts. Starting it restarts
        // the stream every recursive watcher shares, which drops the commit's event: the fake delivers none.
        if (!committed) {
          committed = true;
          other.commit(other.main, "work");
        }
        return scan;
      },
    };
    const watches = createWorkWatches(own, untimedLog(logged), fakeWatch, true);
    const { stop } = await watches.watch(other.main, () => {});
    try {
      const head = other.git(other.main, "rev-parse", "HEAD");
      const heads = async () => [...((await watches.shown(other.main))?.collected.heads.values() ?? [])];
      await until(async () => (await heads()).includes(head));
    } finally {
      stop();
      watches.close();
      await real.close();
      await other.dispose();
    }
    expect(logged).toEqual([]);
  });

  it("asks git again when a worktree's folder comes or goes, not when only its times change", async () => {
    const { git, calls } = countedGit();
    const own = createScanner(git);
    const watches = createWorkWatches(own, untimedLog(logged), fakeWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const worktrees = made.find((w) => w.path === join(repo.main, ".git", "worktrees") && !w.closed);
      await watches.shown(repo.main);
      calls.length = 0;
      // Windows reports git reading a worktree's folder as a change to it (BUG-44).
      worktrees?.hear("change", "story-1");
      await watches.scan(repo.main);
      expect(calls).toEqual([]);
      worktrees?.hear("rename", "story-1");
      await until(() => calls.includes("worktrees"));
    } finally {
      stop();
      watches.close();
      await own.close();
    }
    expect(logged).toEqual([]);
  });
});
