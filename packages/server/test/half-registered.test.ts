/**
 * BUG-108: while a git makes or removes a worktree, its registration is half there for a moment and every
 * `git worktree list` in the repository fails. What Featra reads or does then works once the registration is whole, or
 * gone; one that stays half there is reported in git's own words. Real git in a temporary repository, and the real
 * scanner, card actions and git modules; only what the other git does next is played, once Featra's first try failed.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCardActions } from "../src/card-actions.ts";
import type { Git } from "../src/foreign-git.ts";
import { GitFailure, halfRegistered, LOCK_WAITS, runGit, runPatiently, saysBusy } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { checkoutAt, createCheckoutSweep, FEATURE_CHECKS_PREFIX } from "../src/temp-checkout.ts";
import { createScanner } from "../src/work-scan.ts";
import { removeWorktree } from "../src/worktree-remove.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { afterFirstFailure, HALF_THERE, halfRegister } from "./half-registered.ts";
import { CAN_HOLD, holdFolder, isRemoval, releaseAll } from "./held-folder.ts";
import { leftoverCheckout } from "./leftover-checkout.ts";

let repo: CardRepo;
let half: Awaited<ReturnType<typeof halfRegister>>;
let tree: string;

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  repo.commit(repo.main, "plan");
  tree = repo.worktree("topic", "topic");
});
afterEach(async () => {
  await releaseAll();
  await repo.dispose();
});

const LIST = ["worktree", "list", "--porcelain"];
/** A git that ended with `code`, saying `stderr`. */
const says = (stderr: string, code = 128) => ({ code, stdout: "", stderr });

/** Saves FEAT-1's title as the card pane does, with git run by `run`. */
async function rename(run: typeof runGit) {
  const scanner = createScanner(createRepoGit("git", run));
  try {
    const actions = createCardActions({ scan: scanner.scan, now: () => new Date("2026-11-10T09:30:00Z") });
    return await actions.update(repo.main, "FEAT-1", { field: "title", from: "FEAT-1", to: "Renamed" });
  } finally {
    await scanner.close();
  }
}

describe("a card saved while a registration is half there", () => {
  it.each(["finish", "drop"] as const)("is saved once the other git's %s is done", async (then) => {
    half = await halfRegister(repo);
    const { run, refused } = afterFirstFailure(half[then]);
    expect(await rename(run)).toMatchObject({ ok: true, view: { title: "Renamed" } });
    expect(refused).toHaveLength(1);
  });

  it("is refused in git's own words, after a set number of tries, when it stays half there", async () => {
    half = await halfRegister(repo);
    const { run, refused } = afterFirstFailure(async () => {});
    const failure: unknown = await rename(run).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(GitFailure);
    expect(String(failure)).toMatch(HALF_THERE);
    expect(refused).toHaveLength(LOCK_WAITS.length + 1);
  });
});

describe("the other lists of worktrees", () => {
  it("finds the checkout that has a branch once the registration is whole", async () => {
    half = await halfRegister(repo);
    const { run, refused } = afterFirstFailure(half.finish);
    expect(resolve((await createMergeGit("git", run).checkoutOf(repo.main, "topic")) ?? "")).toBe(tree);
    expect(refused).toHaveLength(1);
  });

  it("sweeps a checkout a quit left behind once the registration is whole", async () => {
    const left = await leftoverCheckout(repo, repo.git(repo.main, "rev-parse", "HEAD"), FEATURE_CHECKS_PREFIX, {
      old: true,
    });
    half = await halfRegister(repo);
    const { run, refused } = afterFirstFailure(half.finish);
    const sweep = createCheckoutSweep(createMergeGit("git", run), [FEATURE_CHECKS_PREFIX], () => {});
    sweep.sweep([repo.main]);
    await sweep.idle();
    expect(refused).toHaveLength(1);
    expect(existsSync(left)).toBe(false);
  });

  it("finishes a held worktree's removal once the registration is whole", { skip: !CAN_HOLD }, async () => {
    // First: elsewhere than on Windows, the hold keeps anything new out of the folder both are in.
    half = await halfRegister(repo);
    const release = await holdFolder(tree);
    const { run, refused } = afterFirstFailure(half.finish);
    const git: Git = async (dir, args, options) => {
      const r = await run("git", dir, args, options);
      if (isRemoval(args) && r.code !== 0) await release();
      return r;
    };
    const removed = await removeWorktree(git, repo.main, tree);
    expect(removed).toEqual({ dropped: true, note: null });
    expect(refused).toHaveLength(1);
    expect(existsSync(tree)).toBe(false);
  });
});

describe("the writes that read every registration", () => {
  it("makes a temporary checkout once the registration is whole", async () => {
    half = await halfRegister(repo);
    // The look for checkouts to forget reads the list first, so only the write's own refusals count here.
    const { run, refused } = afterFirstFailure(half.finish);
    const git = createMergeGit("git", (command, dir, args, options) =>
      args.includes("add") ? run(command, dir, args, options) : runGit(command, dir, args, options),
    );
    const made = await checkoutAt(git, repo.main, repo.git(repo.main, "rev-parse", "HEAD"), FEATURE_CHECKS_PREFIX);
    expect(made).toMatchObject({ ok: true });
    expect(refused).toHaveLength(1);
    if (made.ok) await git.removeFolder(repo.main, made.checkout.folder, { mayLose: "any" });
  });

  it("deletes a branch once the registration is whole", async () => {
    repo.git(repo.main, "branch", "old");
    half = await halfRegister(repo);
    const { run, refused } = afterFirstFailure(half.finish);
    const deleted = await createMergeGit("git", run).move(repo.main, ["branch", "-D", "old"]);
    expect(deleted.code).toBe(0);
    expect(refused).toHaveLength(1);
  });
});

describe("which failures mean a registration is half there", () => {
  /** Both as git 2.55 printed them while other gits made and removed worktrees. */
  const COMMONDIR = "fatal: failed to read .git/worktrees/w3/commondir: No such file or directory\n";
  const LOCKED = "fatal: failed to read '.git/worktrees/w3/locked': No such file or directory\n";

  it("is git's own failure to read a registration's file, in any language", () => {
    expect(halfRegistered(LIST, says(COMMONDIR))).toBe(true);
    expect(halfRegistered(LIST, says(LOCKED))).toBe(true);
    const german = "Schwerwiegend: Fehler beim Lesen von '/repo/.git/worktrees/w3/locked': Datei nicht gefunden\n";
    expect(halfRegistered(LIST, says(german))).toBe(true);
    // Some languages put words between the path and the system's reason.
    for (const said of [
      "commondir okunamadı",
      "commondir을(를) 읽는데 실패했습니다",
      "commondir の読み込みに失敗しました",
      "locked」失敗",
    ])
      expect(halfRegistered(LIST, says(`fatal: .git/worktrees/w3/${said}: No such file or directory\n`))).toBe(true);
    expect(halfRegistered(["fetch", "origin"], says(COMMONDIR, 1))).toBe(true);
  });

  it("is no other failure, nor a success", () => {
    expect(halfRegistered(LIST, says("fatal: not a git repository\n"))).toBe(false);
    expect(halfRegistered(LIST, says(COMMONDIR, 0))).toBe(false);
    const listed = "error: Your local changes would be overwritten by merge:\n\tworktrees/w3/commondir\n";
    expect(halfRegistered(["merge", "--ff-only", "abc"], says(listed))).toBe(false);
    const other = "fatal: cannot open .git/worktrees/w3/locked.txt: No such file or directory\n";
    expect(halfRegistered(LIST, says(other))).toBe(false);
  });

  it("isn't one a hook's own git met, which would run the hook again", () => {
    for (const args of [["commit"], ["push", "origin"], ["merge", "abc"], ["-c", "a.b=c", "rebase", "main"]])
      expect(halfRegistered(args, says(COMMONDIR))).toBe(false);
  });

  it("isn't one of a removal that began deleting, which must not run again", () => {
    const began = `error: failed to delete '/repo/w': Permission denied\n${COMMONDIR}`;
    expect(halfRegistered(["worktree", "remove", "--force", "/repo/w"], says(began))).toBe(false);
  });

  it("isn't said as git being busy: waiting on doesn't mend one that stays so", () => {
    expect(saysBusy(LIST, says(COMMONDIR))).toBe(false);
  });

  it("isn't tried again for a worktree that is there, whose post-checkout hook has run", async () => {
    const runs: string[][] = [];
    const run = (_dir: string, args: string[]) => {
      runs.push(args);
      return Promise.resolve(says(COMMONDIR));
    };
    await runPatiently(run, repo.main, ["worktree", "add", tree, "topic"], [1, 1]);
    expect(runs).toHaveLength(1);
    await runPatiently(run, repo.main, ["worktree", "add", join(repo.root, "new"), "topic"], [1, 1]);
    expect(runs).toHaveLength(4);
  });
});
