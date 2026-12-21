/**
 * A card commit Featra publishes while another git holds the branch's lock for a moment (PR #140 re-review: Dismiss in
 * the Inbox refused as busy under load). Git takes `refs/heads/<branch>.lock` for every ref it writes, and on Windows a
 * reader can hold the ref file as git renames its lock over it: either way the branch didn't move, and the publish is
 * tried again briefly. A branch that did move is never retried. Real git in a temporary repository; where a test
 * says, the git run stands in for another writer.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMergeGit } from "../src/merge-git.ts";
import { BUSY_RETRY, runGit, runPatiently } from "../src/git-run.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args).trim();
const CARD = ".featra/cards/BUG-1-card.md";
const input = { path: CARD, text: "---\nid: BUG-1\n---\n", message: "BUG-1: knowledge dismissed" };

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

describe("a card commit on a branch nobody has checked out", () => {
  it("is published once another git lets go of the branch's lock", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    const lock = join(
      git(repo.main, "rev-parse", "--path-format=absolute", "--git-common-dir"),
      "refs/heads/topic.lock",
    );
    await writeFile(lock, "");
    let tries = 0;
    // Another git holds the lock until Featra's first try at moving the branch has failed.
    const run: typeof runGit = async (command, root, args, options) => {
      const r = await runGit(command, root, args, options);
      if (args[0] === "update-ref" && ++tries === 1) await rm(lock, { force: true });
      return r;
    };
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(tries).toBe(2);
    expect(done).toBe("made");
    expect(git(repo.main, "rev-parse", "topic~1")).toBe(tip);
    expect(git(repo.main, "log", "-1", "--format=%s", "topic")).toBe(input.message);
  });

  it("is refused, without trying again, when the branch moved before it was published", async () => {
    const tip = git(repo.main, "rev-parse", "topic");
    let tries = 0;
    // Another writer moves the branch between Featra's look and its publish.
    const run: typeof runGit = async (command, root, args, options) => {
      if (args[0] === "update-ref" && ++tries === 1) {
        git(
          repo.main,
          "update-ref",
          "refs/heads/topic",
          git(repo.main, "commit-tree", "-p", tip, "-m", "other", `${tip}^{tree}`),
        );
      }
      return runGit(command, root, args, options);
    };
    const done = await createMergeGit("git", run).commitCardOn(repo.main, "topic", input, { parent: tip });
    expect(done).toBe("busy");
    expect(tries).toBe(1);
    expect(git(repo.main, "log", "-1", "--format=%s", "topic")).toBe("other");
  });
});

describe("a git write held by a lock that is never let go", () => {
  it("is run once and retried 20 times, 100 ms apart, as the docs say, then given up", async () => {
    expect(BUSY_RETRY).toEqual({ maxRetries: 20, retryDelay: 100 });
    let runs = 0;
    // Git names a lock by its full path (lockfile.c's `absolute_path`).
    const held = { code: 128, stdout: "", stderr: "fatal: Unable to create '/x/refs/heads/topic.lock': File exists." };
    const started = Date.now();
    expect(await runPatiently(async () => (runs++, held), "x", ["update-ref"])).toBe(held);
    expect(runs).toBe(21);
    expect(Date.now() - started).toBeGreaterThanOrEqual(20 * 100 - 50);
  });
});
