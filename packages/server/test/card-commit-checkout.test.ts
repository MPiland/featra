/**
 * BUG-99: a checkout that is busy, moves on or has the user's own changes while Featra commits a card in it, as
 * `git commit -- <card>` treated it. Real git, worktrees and scanner (card-commit-world.ts); what changes meanwhile is
 * done just before one of the gits Featra runs (git-moments.ts), never by timing.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GIT_BUSY, runGit } from "../src/git-run.ts";
import { BRANCH, commitWorld, PATH } from "./card-commit-world.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import type { Moment } from "./git-moments.ts";

withoutInheritedGitConfig();

const w = commitWorld();
const { git, tip, status, file, read, write, writeWith, refusedAsItWas, committed } = w;
const INDEXED: Moment = (args, env) => args[0] === "update-index" && !env["GIT_INDEX_FILE"];
const WRITES: Moment = (args) => args[0] === "write-tree";
const MOVES: Moment = (args) => args[0] === "update-ref";

/** `other.txt` changed differently on a branch and in the checkout, so joining them stops. */
function conflict() {
  git("switch", "-q", "-c", "theirs");
  writeFileSync(join(w.side, "other.txt"), "theirs\n");
  git("commit", "-qam", "theirs");
  git("switch", "-q", BRANCH);
  writeFileSync(join(w.side, "other.txt"), "ours\n");
  git("commit", "-qam", "ours");
}

const away = () => void git("switch", "-q", "elsewhere");

/** The card is on its own branch, and the checkout is on the other one with nothing changed. */
function onItsOwnBranchOnly() {
  expect(committed()).toBe(w.text);
  expect(w.repo.git(w.repo.main, "rev-parse", "elsewhere")).toBe(w.old);
  expect(git("diff", "--cached", "--name-only")).toBe("");
  expect(status()).toBe("");
}

describe("an operation in progress in the checkout", () => {
  it.each([
    ["merge", "merge", "MERGE_HEAD"],
    ["cherry-pick", "cherry-pick", "CHERRY_PICK_HEAD"],
    ["rebase", "rebase", "rebase-merge"],
  ])("refuses the write in a %s, which stays as it was", async (what, command, left) => {
    conflict();
    await read();
    expect(() => git(command, "theirs")).toThrow("Command failed");
    const at = git("rev-parse", "HEAD");
    const dir = git("rev-parse", "--absolute-git-dir");
    expect(await refusedAsItWas()).toContain(`in the middle of a ${what}`);
    expect(git("rev-parse", "HEAD")).toBe(at);
    expect(existsSync(join(dir, left))).toBe(true);
    git(command, "--abort");
  });

  it("refuses the write in a stopped `git am`, in words that are true of it", async () => {
    conflict();
    const patch = join(w.repo.root, "theirs.patch");
    writeFileSync(patch, `${git("format-patch", "-1", "--stdout", "theirs")}\n`);
    await read();
    expect(() => git("am", patch)).toThrow("Command failed");
    expect(await refusedAsItWas()).toContain("in the middle of a rebase or patch.");
    git("am", "--abort");
  });

  it("commits the card in a revert, as git does, which stays as it was", async () => {
    conflict();
    await read();
    git("revert", "--no-commit", "HEAD");
    const at = git("rev-parse", "REVERT_HEAD");
    expect(status()).toBe("M  other.txt");
    expect(await write()).toBeNull();
    expect(git("show", "--name-only", "--format=", "HEAD")).toBe(PATH);
    expect(git("rev-parse", "REVERT_HEAD")).toBe(at);
    expect(status()).toBe("M  other.txt");
  });
});

describe("a merge begun while Featra writes", () => {
  it("refuses the write, and the merge goes on as git has it", async () => {
    conflict();
    await read();
    let staged = "";
    const said = await writeWith(INDEXED, () => {
      expect(() => git("merge", "theirs")).toThrow("Command failed");
      staged = git("ls-files", "-s");
    });
    expect(said).toContain("in the middle of a merge");
    expect(tip()).toBe(w.old);
    expect(git("rev-parse", "MERGE_HEAD")).toBe(git("rev-parse", "theirs"));
    expect(git("ls-files", "-s")).toBe(staged);
  });

  it("is refused by git itself once the index has the card, until the branch has it too", async () => {
    conflict();
    await read();
    expect(
      await writeWith(MOVES, () => {
        expect(() => git("merge", "theirs")).toThrow(/local changes[^]*would be overwritten by merge/i);
        expect(existsSync(join(git("rev-parse", "--absolute-git-dir"), "MERGE_HEAD"))).toBe(false);
      }),
    ).toBeNull();
    expect(committed()).toBe(w.text);
    expect(status()).toBe("");
  });
});

describe("a checkout that switches to another branch while Featra writes", () => {
  beforeEach(() => void w.repo.git(w.repo.main, "branch", "elsewhere", BRANCH));

  it.each([
    ["its tree is written", WRITES],
    ["its index takes the card", INDEXED],
  ])("refuses the write when it switches before %s; neither branch nor index gets the card", async (_n, moment) => {
    expect(await writeWith(moment, away)).toContain("isn't on feature/1-ship any more");
    expect([tip(), w.repo.git(w.repo.main, "rev-parse", "elsewhere")]).toEqual([w.old, w.old]);
    expect(git("symbolic-ref", "--short", "HEAD")).toBe("elsewhere");
    expect(status()).toBe("");
  });

  it("commits on its own branch, and leaves the other one clean, when it switches just before the move", async () => {
    expect(await writeWith(MOVES, away)).toBeNull();
    onItsOwnBranchOnly();
  });

  it("does so too when it switches just after the move", async () => {
    const said = await write(async (command, dir, args, options) => {
      const done = await runGit(command, dir, args, options);
      if (args[0] === "update-ref") away();
      return done;
    });
    expect(said).toBeNull();
    onItsOwnBranchOnly();
  });
});

describe("another commit on the branch meanwhile", () => {
  it("refuses the write and keeps that commit", async () => {
    let theirs = "";
    const said = await writeWith(MOVES, () => {
      theirs = git("commit-tree", `${w.old}^{tree}`, "-p", w.old, "-m", "theirs");
      git("update-ref", `refs/heads/${BRANCH}`, theirs, w.old);
    });
    expect(said).toContain("moved meanwhile");
    expect(tip()).toBe(theirs);
    expect(status()).toBe("");
  });
});

describe("the checkout's index", () => {
  it("refuses the write while another git keeps the index locked, before the branch moves", async () => {
    const lock = join(git("rev-parse", "--absolute-git-dir"), "index.lock");
    const before = git("ls-files", "-s");
    const said = await writeWith(INDEXED, () => writeFileSync(lock, ""));
    rmSync(lock);
    expect(said).toMatch(/index\.lock': File exists/);
    expect(said).not.toContain(GIT_BUSY);
    expect(tip()).toBe(w.old);
    expect(git("ls-files", "-s")).toBe(before);
    expect(status()).toBe("");
  });

  it("keeps the user's other staged and unstaged edits, neither committed nor lost", async () => {
    writeFileSync(join(w.side, "other.txt"), "staged\n");
    writeFileSync(join(w.side, "new.txt"), "new\n");
    git("add", "other.txt", "new.txt");
    writeFileSync(join(w.side, "other.txt"), "edited\n");
    const before = status();
    expect(before).toBe("A  new.txt\nMM other.txt");
    expect(await write()).toBeNull();
    expect(git("show", "--name-only", "--format=", "HEAD")).toBe(PATH);
    expect(status()).toBe(before);
    expect(git("show", ":other.txt")).toBe("staged");
  });

  it("refuses a card staged as another version than the disk has, which stays staged", async () => {
    const now = readFileSync(file(), "utf8");
    writeFileSync(file(), now.replace("title: FEAT-1", "title: Staged"));
    git("add", PATH);
    writeFileSync(file(), now);
    expect(await refusedAsItWas()).toContain("is staged as another version");
    expect(git("show", `:${PATH}`)).toContain("title: Staged");
  });

  it("commits the user's own edit with the card it was read with, staged or not, and leaves nothing behind", async () => {
    writeFileSync(file(), readFileSync(file(), "utf8").replace("title: FEAT-1", "title: By hand"));
    git("add", PATH);
    await read();
    expect(await write()).toBeNull();
    expect(committed()).toBe(w.text);
    expect(w.text).toContain("title: By hand");
    expect(status()).toBe("");
  });
});
