/**
 * BUG-77: a card commit on a branch nobody has checked out never moves the branch under a checkout made after Featra
 * looked. Git can't move a ref only while no checkout has it, so the git run here stands in for the user: it checks
 * the branch out at the very moment Featra moves it, before or after, and nothing waits on time. A checkout made
 * before the move keeps its branch and files, and the write is refused as if that checkout had been there first; one
 * made after it has the new files, and the write stands. Real git in a temporary repository.
 */
import { rmSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMergeGit } from "../src/merge-git.ts";
import { runGit } from "../src/git-run.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args).trim();
const CARD = ".featra/cards/BUG-1-card.md";
const input = { path: CARD, text: "---\nid: BUG-1\n---\n", message: "BUG-1: UAT results" };
const MOVE = ["update-ref", "refs/heads/topic"];
const isMove = (args: string[]) => MOVE.every((a, i) => args[i] === a);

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

/** A git run that calls `at` with each move of the branch Featra runs (counted from 1) just before or after it. */
function around(when: "before" | "after", at: (n: number) => void): typeof runGit {
  let moves = 0;
  return async (command, root, args, options) => {
    const n = isMove(args) ? ++moves : 0;
    if (n > 0 && when === "before") at(n);
    const r = await runGit(command, root, args, options);
    if (n > 0 && when === "after") at(n);
    return r;
  };
}

describe("a card commit on a branch checked out while Featra moves it", () => {
  for (const bare of [false, true]) {
    const answer = bare ? "checkedOut" : "busy";
    it(`is ${answer}, with the branch and the checkout as they were, when the checkout came just before the move`, async () => {
      const tip = git(repo.main, "rev-parse", "topic");
      const late = join(repo.root, "late");
      // The user checks the branch out after Featra found no checkout of it, before it moves the branch.
      const run = around("before", (n) => n === 1 && git(repo.main, "worktree", "add", late, "topic"));
      const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip, bare });
      expect(done).toBe(answer);
      expect(git(repo.main, "rev-parse", "topic")).toBe(tip);
      expect(git(late, "rev-parse", "HEAD")).toBe(tip);
      expect(git(late, "status", "--porcelain")).toBe("");
    });
  }

  it("is made, and the checkout has the card, when the checkout came just after the move", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const late = join(repo.root, "late");
    const run = around("after", (n) => n === 1 && git(repo.main, "worktree", "add", late, "topic"));
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(done).toBe("made");
    expect(git(repo.main, "rev-parse", "topic~1")).toBe(tip);
    expect(git(late, "rev-parse", "HEAD")).toBe(git(repo.main, "rev-parse", "topic"));
    expect(git(late, "status", "--porcelain")).toBe("");
    expect(git(late, "show", `HEAD:${CARD}`)).toBe(input.text.trim());
  });

  it("is made when that checkout moved the branch on before it could be moved back", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const late = join(repo.root, "late");
    let after = "";
    // The checkout commits on the moved branch before Featra moves it back, so the move back is refused.
    const run = around("before", (n) => {
      if (n === 1) git(repo.main, "worktree", "add", late, "topic");
      if (n === 2) {
        after = git(late, "commit-tree", "-p", "topic", "-m", "the user's", `${tip}^{tree}`);
        git(late, "update-ref", "refs/heads/topic", after);
      }
    });
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(done).toBe("made");
    expect(git(repo.main, "rev-parse", "topic")).toBe(after);
    expect(git(repo.main, "log", "-1", "--format=%s", "topic~1")).toBe(input.message);
  });

  it("throws, and doesn't say it was made, when git refuses to move the branch back and it hasn't moved on", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const late = join(repo.root, "late");
    let moves = 0;
    // The checkout comes just before the move; git then refuses the move back, for a reason other than a lock.
    const run: typeof runGit = async (command, root, args, options) => {
      if (isMove(args) && ++moves === 1) git(repo.main, "worktree", "add", late, "topic");
      if (isMove(args) && moves === 2) return { code: 128, stdout: "", stderr: "fatal: refused" };
      return runGit(command, root, args, options);
    };
    const write = createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    await expect(write).rejects.toThrow(/update-ref.*refused/s);
    expect(moves).toBe(2);
    expect(git(repo.main, "rev-parse", "topic~1")).toBe(tip);
  });

  it("is made when a switch to the branch, carrying another staged file, came just after the move", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    await writeFile(join(repo.main, "other.txt"), "mine\n");
    git(repo.main, "add", "other.txt");
    // The user switches the main checkout to the branch, with a staged file of their own, as Featra moves it.
    const run = around("after", (n) => n === 1 && git(repo.main, "switch", "topic"));
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(done).toBe("made");
    expect(git(repo.main, "rev-parse", "topic~1")).toBe(tip);
    expect(git(repo.main, "symbolic-ref", "HEAD")).toBe("refs/heads/topic");
    expect(git(repo.main, "status", "--porcelain")).toBe("A  other.txt");
  });

  it("is busy, with the branch moved back, when the checkout's folder is gone before Featra looks in it", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const late = join(repo.root, "late");
    // The checkout is made before the move and its folder removed (git still lists it) before Featra looks again.
    const run = around("before", (n) => {
      if (n !== 1) return;
      git(repo.main, "worktree", "add", late, "topic");
      rmSync(late, { recursive: true, force: true });
    });
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(done).toBe("busy");
    expect(git(repo.main, "rev-parse", "topic")).toBe(tip);
  });
});
