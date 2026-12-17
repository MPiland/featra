import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WorkList } from "@featra/work-format";
import { createWorkWatches } from "../src/work-watch.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";
import { untimedLog } from "./untimed-log.ts";
import { countedGit } from "./counted-git.ts";
import { until } from "./until.ts";

/** The shared per-folder watch (ADR 0016), on a real repository, the real git and the real file watcher. */
// Every call the scans make to git.
const { git, calls: gitCalls } = countedGit();
const real = createScanner(git);
// The scans that have finished, so a test can wait for the look a new watch takes once its watchers start (BUG-12).
let scansDone = 0;
const scanner = {
  ...real,
  scan: async (...args: Parameters<typeof real.scan>) => {
    try {
      return await real.scan(...args);
    } finally {
      scansDone++;
    }
  },
};
const logged: string[] = [];
const watches = createWorkWatches(scanner, untimedLog(logged));
let repo: CardRepo;

const features = (list: WorkList) => list.epics.flatMap((e) => e.features.map((f) => f.title));
const titles = (list: WorkList) => list.epics.flatMap((e) => e.features.flatMap((f) => f.stories.map((s) => s.title)));

/** A listener that keeps what it hears; `next(ms)` waits from now for the next list. */
function hearing() {
  const lists: WorkList[] = [];
  let wake: (() => void) | undefined;
  return {
    listener: (list: WorkList) => {
      lists.push(list);
      wake?.();
    },
    next: (ms?: number) =>
      new Promise<WorkList>((resolve, reject) => {
        const timer = ms === undefined ? undefined : setTimeout(() => reject(new Error(`No list in ${ms} ms`)), ms);
        wake = () => {
          const list = lists.shift();
          if (!list) return;
          clearTimeout(timer);
          resolve(list);
        };
        wake();
      }),
  };
}

beforeAll(async () => {
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "draft"));
  await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready"));
  repo.commit(repo.main, "plan");
});

afterAll(async () => {
  watches.close();
  await scanner.close();
  await repo.dispose();
});

describe("work watches", () => {
  it("keeps watching for a listener that joined while the last other listener stopped (BUG-5)", async () => {
    // A pane's socket closes while another opens on the same folder: the old watch stops while the new one's first
    // scan is still running. The new listener must still hear later edits.
    const leaving = await watches.watch(repo.main, () => {});
    const joiner = hearing();
    const joining = watches.watch(repo.main, joiner.listener);
    leaving.stop();
    const { stop } = await joining;
    try {
      await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready", { title: "Edited after the handover" }));
      expect(titles(await joiner.next(1000))).toEqual(["Edited after the handover"]);
    } finally {
      stop();
    }
    expect(logged).toEqual([]);
  });

  it("rescans a card edit from disk alone, without running git", async () => {
    const heard = hearing();
    const before = scansDone;
    const { stop } = await watches.watch(repo.main, heard.listener);
    try {
      // The watchers the first scan started make the watch look once more and ask git again (BUG-24 review): an
      // edit is from disk alone once that look is done.
      await until(() => scansDone >= before + 2);
      gitCalls.length = 0;
      await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready", { title: "Edited on disk" }));
      expect(titles(await heard.next(1000))).toEqual(["Edited on disk"]);
      expect(gitCalls).toEqual([]);
    } finally {
      stop();
    }
    expect(logged).toEqual([]);
  });

  it("asks git again when a branch changes", async () => {
    // A feature branch with its own card, made and then removed before the watch, so only its ref comes back.
    repo.git(repo.main, "checkout", "-q", "-b", "feature/2");
    await repo.write(repo.main, card("FEAT-2", "feature", null, "draft"));
    repo.commit(repo.main, "feature 2");
    const tip = repo.git(repo.main, "rev-parse", "HEAD");
    repo.git(repo.main, "checkout", "-q", "main");
    repo.git(repo.main, "branch", "-q", "-D", "feature/2");

    const heard = hearing();
    const { list, stop } = await watches.watch(repo.main, heard.listener);
    try {
      expect(features(list)).toEqual(["FEAT-1"]);
      repo.git(repo.main, "branch", "feature/2", tip);
      // A full git rescan, which STORY-3's 1 s for card edits doesn't cover: no criterion times it (BUG-12).
      expect(features(await heard.next()).toSorted()).toEqual(["FEAT-1", "FEAT-2"]);
    } finally {
      stop();
    }
    expect(logged).toEqual([]);
  });

  it("asks git again when a worktree goes, and when the last one goes", async () => {
    // Without a checkout, so nothing of the worktree is watched but git's own `worktrees` folder.
    const paths = ["a", "b"].map((name) => {
      const path = join(repo.root, `bare-${name}`);
      repo.git(repo.main, "worktree", "add", "-q", "--no-checkout", "-b", `claude/bare-${name}`, path);
      return path;
    });
    const heard = hearing();
    const { stop } = await watches.watch(repo.main, heard.listener);
    try {
      for (const path of paths) {
        gitCalls.length = 0;
        repo.git(repo.main, "worktree", "remove", "--force", path);
        await until(() => gitCalls.includes("worktrees"));
      }
    } finally {
      stop();
    }
    expect(logged).toEqual([]);
  });
});
