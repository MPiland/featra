/**
 * Ending a feature whose branch is checked out in a worktree whose folder is missing (BUG-102): Approve and Merge to
 * main name the folder and what to do, and change nothing. The same for the base's own folder. Real feature end,
 * scanner, card lane and git on a real repository; the clock, the check command and the chat manager are faked.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";

const w = featureWorld();
const held = () => join(w.repo.root, "held");
const told = () => `The folder ${held()} is missing. Bring it back, or run: git worktree remove "${held()}"`;
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args);

/** A worktree with `branch` checked out, whose folder is then deleted. */
async function lose(branch: string) {
  git("worktree", "add", "-q", held(), branch);
  await rm(held(), { recursive: true });
}

it("Approve names the feature's missing folder, and approves nothing", async () => {
  await w.start({ remote: false });
  const tip = w.tip(FEATURE_BRANCH);
  await lose(FEATURE_BRANCH);
  await expect(w.features.approve(w.repo.main, "FEAT-1")).rejects.toMatchObject({ message: told() });
  expect(w.tip(FEATURE_BRANCH)).toBe(tip);
});

it("Merge to main names it, and merges once the user has git forget it", async () => {
  await w.start({ remote: false });
  await w.acceptOnBranch();
  await w.settle();
  await w.poll();
  await lose(FEATURE_BRANCH);
  const merge = () => w.features.merge(w.repo.main, "FEAT-1");
  await expect(merge()).rejects.toMatchObject({ message: told() });
  git("worktree", "remove", held());
  await w.settle();
  await w.poll();
  await merge();
  expect(w.onMain().status).toBe("done");
});

it("Merge to main names the base's own missing folder, and leaves the base where it was", async () => {
  await w.start({ remote: false });
  await w.acceptOnBranch();
  git("switch", "-q", "-c", "aside");
  await w.settle();
  await w.poll();
  const base = w.tip("main");
  await lose("main");
  await expect(w.features.merge(w.repo.main, "FEAT-1")).rejects.toMatchObject({ message: told() });
  expect(w.tip("main")).toBe(base);
});
