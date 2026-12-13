/**
 * STORY-97 final review: a commit made "bare" (`guard.bare`, the hand-in's) never lands in a checkout. A checkout that
 * appears between the guard and the publish, and a worktree in the middle of rebasing the branch, count as checked
 * out: nothing is committed, and no branch or file moves. Real git in a temporary repository; where a test says, the
 * git run stands in for the user, checking the branch out just before Featra looks again.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMergeGit } from "../src/merge-git.ts";
import { runGit } from "../src/git-run.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args).trim();
const CARD = ".featra/cards/BUG-1-card.md";
const input = { path: CARD, text: "---\nid: BUG-1\n---\n", message: "BUG-1: knowledge handed in" };

beforeEach(async () => {
  repo = await cardRepo();
  git(repo.main, "config", "user.name", "Test");
  git(repo.main, "config", "user.email", "test@example.invalid");
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "start");
  git(repo.main, "branch", "topic");
});
afterEach(async () => {
  await rm(repo.root, { recursive: true, force: true });
});

describe("a bare card commit", () => {
  it("is refused when a checkout of the branch appears before it is published, and nothing moves", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const late = join(repo.root, "late");
    let lists = 0;
    // The user checks the branch out after Featra's first look, before the commit is published.
    const run: typeof runGit = async (command, root, args, options) => {
      if (args[0] === "worktree" && args[1] === "list" && ++lists === 2)
        git(repo.main, "worktree", "add", late, "topic");
      return runGit(command, root, args, options);
    };
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip, bare: true });
    expect(lists).toBe(2);
    expect(done).toBe("checkedOut");
    expect(git(repo.main, "rev-parse", "topic")).toBe(tip);
    expect(git(late, "rev-parse", "HEAD")).toBe(tip);
    expect(git(late, "status", "--porcelain")).toBe("");
  });

  it("is made while a detached checkout listed by git is gone from the disk, as a temporary one removed meanwhile", async () => {
    // A bug's or a feature's checks remove their temporary checkout as they end: git lists it until it is pruned.
    const gone = join(repo.root, "gone");
    git(repo.main, "worktree", "add", "--detach", gone, "topic");
    await rm(gone, { recursive: true, force: true });
    expect(git(repo.main, "worktree", "list", "--porcelain")).toContain("detached");
    const tip = git(repo.main, "rev-parse", "topic");
    const mg = createMergeGit();
    expect(await mg.checkoutOf(repo.main, "topic")).toBeNull();
    expect(await mg.commitCardOn(repo.main, "topic", input, { parent: tip, bare: true })).toBe("made");
    expect(git(repo.main, "rev-parse", "topic")).not.toBe(tip);
  });

  for (const backend of ["--merge", "--apply"] as const) {
    it(`is refused while a worktree is rebasing the branch (${backend}), and nothing moves`, async () => {
      // The branch and main change the same line, so the rebase stops on a conflict with the branch half rebased.
      await writeFile(join(repo.main, "notes.txt"), "main\n");
      repo.commit(repo.main, "main's line");
      const busy = join(repo.root, "busy");
      git(repo.main, "worktree", "add", busy, "topic");
      await writeFile(join(busy, "notes.txt"), "topic\n");
      repo.commit(busy, "topic's line");
      const tip = git(repo.main, "rev-parse", "topic");
      expect(() => repo.git(busy, "rebase", backend, "main")).toThrow(/rebase/);
      const mg = createMergeGit();
      expect(resolve((await mg.checkoutOf(repo.main, "topic")) ?? "")).toBe(busy);
      expect(await mg.commitCardOn(repo.main, "topic", input, { parent: tip, bare: true })).toBe("checkedOut");
      expect(git(repo.main, "rev-parse", "topic")).toBe(tip);
      expect(await readFile(join(busy, "notes.txt"), "utf8")).toContain("<<<<<<<");
    });
  }
});
