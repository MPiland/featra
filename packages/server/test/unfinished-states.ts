/**
 * How the BUG-98 tests leave something unfinished in STORY-1's folder, by the git a user would run, and what Merge says
 * of each.
 */
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { mergePuttingAside } from "./nested-site.ts";
import { STORY_BRANCH, type MergeWorld as World } from "./story-merge-world.ts";

export const UNFINISHED = "STORY-1 has an unfinished merge or update. Finish it first.";
export const SEARCHING = "STORY-1 has an unfinished search through its commits. Finish it first.";
const UNREAD = "Couldn't check STORY-1's folder. Try again.";

/** Git in the story's folder, stopped by `args`: it must not end well. */
export const stops = ({ w }: World, ...args: string[]) =>
  expect(() => w.repo.git(w.tree, ...args)).toThrow("Command failed");

/** A commit of `work.txt` on another branch that clashes with the story's. */
async function clash({ w }: World) {
  w.repo.git(w.repo.main, "branch", "clash", `${STORY_BRANCH}~2`);
  await w.repo.commitOn("clash", (tree) => writeFile(join(tree, "work.txt"), "clash\n"), "clash");
}

/** A rebase that stopped part way: git also fails when it doesn't begin one, as over a changed file. */
export function rebase(m: World) {
  stops(m, "rebase", "-q", "--force-rebase", "-x", "false", "HEAD~1");
  expect(existsSync(m.w.repo.git(m.w.tree, "rev-parse", "--git-path", "rebase-merge").trim())).toBe(true);
}

/** A merge begun in the story's folder that changes no file; its card's changes stay in the folder. */
export function beginMerge({ w }: World) {
  const side = w.repo.git(w.tree, "commit-tree", "-p", "HEAD~1", "-m", "side", "HEAD^{tree}").trim();
  w.repo.git(w.tree, "merge", "-q", "--no-commit", "-s", "ours", side);
}

/** A rebase begun during a search: git took the folder off its branch for the search, so the rebase names none. */
export function rebaseInSearch(m: World) {
  m.w.repo.git(m.w.tree, "bisect", "start", STORY_BRANCH, `${STORY_BRANCH}~2`);
  m.w.repo.git(m.w.tree, "checkout", "-q", "--detach", STORY_BRANCH);
  rebase(m);
}

/** How each is left unfinished in the story's folder, and what Merge says. */
export const STATES: [string, (m: World) => unknown, string][] = [
  ["a rebase", rebase, UNFINISHED],
  [
    "a rebase that put a changed file aside",
    async (m) => {
      await writeFile(join(m.w.tree, "work.txt"), "changed\n");
      stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    },
    UNFINISHED,
  ],
  ["a rebase by patches", async (m) => (await clash(m), stops(m, "rebase", "-q", "--apply", "clash")), UNFINISHED],
  [
    "a rebase whose folder is back on its branch",
    (m) => (rebase(m), m.w.repo.git(m.w.tree, "checkout", "-q", STORY_BRANCH)),
    UNFINISHED,
  ],
  ["a merge that stopped", async (m) => (await clash(m), stops(m, "merge", "-q", "clash")), UNFINISHED],
  [
    "a merge that put a changed file aside",
    async (m) => {
      await writeFile(join(m.w.tree, "work.txt"), "changed\n");
      mergePuttingAside(m.w.repo, m.w.tree);
    },
    UNFINISHED,
  ],
  ["a merge that changes nothing", (m) => mergePuttingAside(m.w.repo, m.w.tree), UNFINISHED],
  ["a commit being copied", async (m) => (await clash(m), stops(m, "cherry-pick", "clash")), UNFINISHED],
  [
    "two commits being copied, between them",
    async (m) => {
      await clash(m);
      stops(m, "cherry-pick", "clash", `${STORY_BRANCH}~1`);
      m.w.repo.git(m.w.tree, "commit", "-q", "-a", "--allow-empty", "-m", "copied");
    },
    UNFINISHED,
  ],
  ["a commit being undone", async (m) => (await clash(m), stops(m, "revert", "--no-edit", "clash")), UNFINISHED],
  [
    "a patch that doesn't apply",
    async (m) => {
      const patch = join(m.w.repo.root, "a.patch");
      const diff = "diff --git a/none.txt b/none.txt\n--- a/none.txt\n+++ b/none.txt\n@@ -1 +1 @@\n-one\n+two\n";
      await writeFile(patch, `From: A <a@example.invalid>\nSubject: [PATCH] a\n\n---\n${diff}`);
      stops(m, "am", "-q", patch);
    },
    UNFINISHED,
  ],
  ["a search through its commits", (m) => m.w.repo.git(m.w.tree, "bisect", "start", "HEAD", "HEAD~3"), SEARCHING],
  [
    "a folder that can't be read",
    // Git hides the file, and Windows doesn't open a hidden one to write it anew.
    async (m) => {
      await rm(join(m.w.tree, ".git"));
      await writeFile(join(m.w.tree, ".git"), "gitdir: nowhere\n");
    },
    UNREAD,
  ],
  [
    "a folder whose repository isn't one any more",
    async (m) => {
      await mkdir(join(m.w.repo.root, "empty"));
      await rm(join(m.w.tree, ".git"));
      await writeFile(join(m.w.tree, ".git"), "gitdir: ../empty\n");
    },
    UNREAD,
  ],
  ["a rebase begun in a search through its commits", rebaseInSearch, UNFINISHED],
];
