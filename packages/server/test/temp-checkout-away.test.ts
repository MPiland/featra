/**
 * BUG-91: git keeps every worktree whose folder is only away, as on an unplugged drive, when Featra makes a temporary
 * checkout; only Featra's own temporary ones whose folder is gone are forgotten. The real checkout (temp-checkout.ts),
 * real git and a real repository; a folder is away by being renamed.
 */
import { existsSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMergeGit } from "../src/merge-git.ts";
import {
  BUG_CHECKS_PREFIX,
  FEATURE_CHECKS_PREFIX,
  PREVIEW_PREFIX,
  checkoutAt,
  ownerFileOf,
  removeCheckout,
} from "../src/temp-checkout.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { endOtherProcesses, leftoverCheckout, otherProcess } from "./leftover-checkout.ts";

const git = createMergeGit();
let repo: CardRepo;
let tip: string;
beforeEach(async () => {
  repo = await cardRepo();
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "first");
  tip = repo.git(repo.main, "rev-parse", "HEAD");
});
afterEach(async () => {
  endOtherProcesses();
  await repo.dispose();
});

/** Makes a temporary checkout as a feature's checks do, and removes it. */
async function checkOut() {
  const made = await checkoutAt(git, repo.main, tip, FEATURE_CHECKS_PREFIX);
  if (!made.ok) throw new Error(made.error);
  await removeCheckout(git, made.checkout);
}

const listed = () => repo.git(repo.main, "worktree", "list");

describe("a temporary checkout", () => {
  it("leaves git every worktree whose folder is only away, with what was staged there", async () => {
    const story = repo.worktree("story", "story");
    await writeFile(join(story, "notes.txt"), "staged\n");
    repo.git(story, "add", "notes.txt");
    const detached = join(repo.root, "detached");
    repo.git(repo.main, "worktree", "add", "-q", "--detach", detached, tip);
    for (const folder of [story, detached]) await rename(folder, `${folder}-unplugged`);

    await checkOut();

    for (const folder of [story, detached]) await rename(`${folder}-unplugged`, folder);
    expect(repo.git(story, "rev-parse", "--abbrev-ref", "HEAD")).toBe("story");
    expect(repo.git(story, "diff", "--cached", "--name-only")).toBe("notes.txt");
    expect(repo.git(detached, "rev-parse", "HEAD")).toBe(tip);
  });

  it("makes git forget Featra's own of every kind whose folder is gone, and only those", async () => {
    const owner = await otherProcess(false);
    const leftover = (prefix: string) => leftoverCheckout(repo, tip, prefix, { owner });
    const gone = [];
    for (const prefix of [BUG_CHECKS_PREFIX, FEATURE_CHECKS_PREFIX, PREVIEW_PREFIX]) gone.push(await leftover(prefix));
    const there = await leftover(BUG_CHECKS_PREFIX);
    for (const folder of gone) await rm(folder, { recursive: true });

    await checkOut();

    for (const folder of gone) {
      expect(listed()).not.toContain(basename(folder));
      expect(existsSync(ownerFileOf(folder))).toBe(false);
    }
    expect(existsSync(there)).toBe(true);
    expect(listed()).toContain(basename(there));
    await removeCheckout(git, { top: repo.main, folder: there });
  });
});
