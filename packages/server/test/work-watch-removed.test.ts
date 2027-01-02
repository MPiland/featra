/**
 * A feature's worktree that another program removes, or whose folder goes missing, while Featra reads the project
 * (BUG-157): what is shown, how often git is asked, and what starting and ending watchers does on each system.
 */
import type { FSWatcher } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ownedIn } from "../src/card-actions.ts";
import { targetsOf, watchTargets, type Recursive } from "../src/work-watch-targets.ts";
import { BRANCH, lostWorktree, missingLine, ON_BRANCH, shown } from "./lost-worktree.ts";
import { until } from "./until.ts";

const w = lostWorktree();
type Watches = Awaited<ReturnType<typeof w.watching>>;

const SYSTEMS: [string, Recursive][] = [
  ["Windows", "own"],
  ["Linux", "folders"],
  ["macOS", "shared"],
];

describe.each(SYSTEMS)("a feature whose worktree another program removed, its report lost on %s", (_system, how) => {
  it("stays when the worktree goes between the scan's read of git and of its folder", async () => {
    const watches = await w.watching(how);
    w.betweenReads = [w.removeSide];
    await watches.fresh(w.repo.main);
    expect(w.betweenReads).toEqual([]);
    expect(await watches.now()).toEqual(ON_BRANCH);
    // Nobody heard a list without it either.
    expect(w.heardWithout()).toEqual([]);
    expect(w.logged).toEqual([]);
  });

  it("stays when the next scan goes by what git said before", async () => {
    const watches = await w.watching(how);
    w.removeSide();
    const scan = await watches.scan(w.repo.main);
    expect(shown(scan?.list)).toEqual(ON_BRANCH);
    expect(w.heardWithout()).toEqual([]);
    expect(w.logged).toEqual([]);
  });
});

/** Commits on the feature's branch, as another program would, when the watcher on `path` starts or ends. */
const commitAs = (when: "start" | "end", path: string) => {
  let commit = "";
  w.watcherGoes = (what, at) => {
    if (commit || what !== when || at !== path) return;
    commit = w.repo.git(w.repo.main, "commit-tree", "-p", "main", "-m", "work", `${BRANCH}^{tree}`);
    w.repo.git(w.repo.main, "update-ref", `refs/heads/${BRANCH}`, commit);
  };
  return () => commit;
};
const tipOf = async (watches: Watches) =>
  (await watches.last()).collected.git.branches.find((b) => b.name === BRANCH)?.head;

describe("a commit whose report macOS drops", () => {
  it("is seen when a scan starts to watch a missing folder's parent", async () => {
    const watches = await w.watching("shared");
    await w.loseFolder();
    const commit = commitAs("start", w.repo.root);
    await watches.scan(w.repo.main);
    await until(() => commit() !== "");
    await until(async () => (await tipOf(watches)) === commit());
    expect(await watches.now()).toEqual(ON_BRANCH);
  });

  it("is seen when a scan only starts a watcher, on one folder alone", async () => {
    const watches = await w.watching("shared");
    // A worktree with no cards: only its own folder gets a watcher, and none ends.
    const { repo } = w;
    const empty = repo.git(repo.main, "commit-tree", "-m", "none", repo.git(repo.main, "mktree"));
    const bare = join(repo.root, "bare");
    repo.git(repo.main, "worktree", "add", "-q", "-b", "bare", bare, empty);
    const ended: string[] = [];
    const commit = commitAs("start", bare);
    const commits = w.watcherGoes;
    w.watcherGoes = (what, path) => {
      if (what === "end" && !commit()) ended.push(path);
      commits(what, path);
    };
    await watches.fresh(repo.main);
    expect(commit()).not.toBe("");
    expect(ended).toEqual([]);
    await until(async () => (await tipOf(watches)) === commit());
  });

  it("is seen when a scan only ends the watchers of a removed worktree", async () => {
    const watches = await w.watching("shared");
    w.removeSide();
    const commit = commitAs("end", w.side);
    await watches.fresh(w.repo.main);
    expect(commit()).not.toBe("");
    await until(async () => (await tipOf(watches)) === commit());
  });
});

/** Whether each look at the project asks for another, until one doesn't; a look that went on would never end. */
const looks = (recursive: Recursive) => {
  const set = { watchers: new Map<string, FSWatcher>(), closed: false, gitChanged: false };
  const { rewatch } = watchTargets(w.watchFolder, () => {}, recursive);
  return async () => {
    set.gitChanged = false;
    const asked: boolean[] = [];
    do asked.push(await rewatch(set, targetsOf(w.repo.main, await w.scanner.scan(w.repo.main))));
    while (asked.at(-1) && asked.length < 10);
    return { asked, git: set.gitChanged };
  };
};

describe("the rescan that follows a watcher starting or ending", () => {
  it.each<[Recursive, { asked: boolean[]; git: boolean }]>([
    ["shared", { asked: [true, false], git: true }],
    ["own", { asked: [false], git: false }],
  ])("comes once for a removed worktree where watchers share a stream, else not at all (%s)", async (how, want) => {
    const look = looks(how);
    await look();
    w.removeSide();
    expect(await look()).toEqual(want);
    expect(await look()).toEqual({ asked: [false], git: false });
  });

  it.each<[Recursive, boolean]>([
    ["shared", true],
    ["own", false],
  ])("comes once for a folder that stays missing (%s)", async (how, git) => {
    const look = looks(how);
    await look();
    await w.loseFolder();
    expect(await look()).toEqual({ asked: [true, false], git });
    expect(await look()).toEqual({ asked: [false], git: false });
  });
});

describe("a worktree's folder that stays missing", () => {
  it.each<Recursive>(["own", "folders"])(
    "has git asked once more, not again, and its cards shown from its last commit (%s)",
    async (recursive) => {
      const watches = await w.watching(recursive);
      await w.loseFolder();
      await watches.scan(w.repo.main);
      expect(w.gitReads()).toBe(1);
      expect(await watches.now()).toEqual(ON_BRANCH);
      for (let i = 0; i < 4; i++) await watches.scan(w.repo.main);
      expect(w.gitReads()).toBe(1);
      // A later change in git is read once, as in any project.
      await watches.fresh(w.repo.main);
      expect(w.gitReads()).toBe(2);
      expect(await watches.now()).toEqual(ON_BRANCH);
      expect(w.logged).toEqual([missingLine(w.side)]);
    },
  );

  it("has its cards only shown: nothing that acts on cards gets them", async () => {
    await w.loseFolder();
    const scan = await w.scanner.scan(w.repo.main);
    expect(shown(scan?.list)).toEqual(ON_BRANCH);
    expect(ownedIn(scan, "FEAT-1")).toBeNull();
    expect(scan?.away.get("FEAT-1")).toBe(w.side);
  });
});

describe.each(SYSTEMS)("a card its owner really deleted, on %s", (_system, how) => {
  it("goes, and stays gone, when the file is deleted or the deletion is committed", async () => {
    const watches = await w.watching(how);
    await rm(w.repo.file(w.side, "STORY-1"));
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(["On its branch: "]);
    for (let i = 0; i < 3; i++) await watches.scan(w.repo.main);
    expect(w.gitReads()).toBe(1);
    w.repo.commit(w.side, "drop STORY-1");
    await watches.fresh(w.repo.main);
    expect(await watches.now()).toEqual(["On its branch: "]);
    // Also while its folder is missing, and once the worktree is gone.
    await w.loseFolder();
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(["On its branch: "]);
    w.repo.git(w.repo.main, "worktree", "prune");
    await watches.fresh(w.repo.main);
    expect(await watches.now()).toEqual(["On its branch: "]);
  });
});
