/**
 * BUG-112: a scan that asked git before a worktree was removed and reads its files after. The real scanner, git and
 * removal on a real repository; the removal is forced in between.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cardViewIn } from "../src/card-actions.ts";
import type { Git } from "../src/foreign-git.ts";
import { runGit } from "../src/git-run.ts";
import { keepingCards } from "../src/kept-cards.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { removeWorktree } from "../src/worktree-remove.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";

const git: Git = (dir, args, options) => runGit("git", dir, args, options);

describe("a scan that asked git before the removal and reads the files after it", () => {
  let repo: CardRepo | undefined;
  afterEach(() => repo?.dispose());

  /** A story in its own worktree, with a scan during which `change` runs once git has answered it. */
  async function scanAround(change: (tree: string) => Promise<unknown>) {
    const made = await cardRepo();
    repo = made;
    await made.write(made.main, card("FEAT-1", "feature", null, "active"));
    await made.write(made.main, card("STORY-1", "story", "FEAT-1", "Ready"));
    made.commit(made.main, "plan");
    const tree = made.worktree("featra/story-1", "story-1");
    await made.write(tree, card("STORY-1", "story", "FEAT-1", "In Review"));
    made.commit(tree, "in review");
    const repoGit = createRepoGit();
    let ran = false;
    const scanner = createScanner({
      ...repoGit,
      committedCards: async (...args) => {
        const cards = await repoGit.committedCards(...args);
        if (!ran) await change(tree);
        ran = true;
        return cards;
      },
    });
    const status = async () => cardViewIn(await scanner.scan(made.main), "STORY-1")?.status ?? "gone";
    const seen = [await status(), await status()];
    await scanner.close();
    return seen;
  }

  it("reads the card as it was, and the next scan finds it where it is now", async () => {
    const seen = await scanAround((tree) => removeWorktree(git, repo?.main ?? "", tree));
    expect(seen).toEqual(["In Review", "Ready"]);
  });

  it("doesn't bring back a card deleted in the folder before the removal", async () => {
    const seen = await scanAround(async (tree) => {
      await rm(repo?.file(tree, "STORY-1") ?? "");
      await removeWorktree(git, repo?.main ?? "", tree);
    });
    expect(seen[0]).toBe("gone");
  });

  it("still takes a card as deleted when nobody removes the folder", async () => {
    const seen = await scanAround((tree) => rm(repo?.file(tree, "STORY-1") ?? ""));
    expect(seen).toEqual(["gone", "gone"]);
  });
});

describe("the cards kept of a folder", () => {
  let repo: CardRepo | undefined;
  afterEach(() => repo?.dispose());

  /** STORY-1, In Review in its own worktree `tree`; and its status as a new scan reads it. */
  async function inReview() {
    const made = await cardRepo();
    repo = made;
    await made.write(made.main, card("FEAT-1", "feature", null, "active"));
    made.commit(made.main, "plan");
    const tree = made.worktree("featra/story-1", "story-1");
    await made.write(tree, card("STORY-1", "story", "FEAT-1", "In Review"));
    const status = async () => {
      const scanner = createScanner(createRepoGit());
      const scan = await scanner.scan(made.main);
      await scanner.close();
      return cardViewIn(scan, "STORY-1")?.status ?? "gone";
    };
    return { made, tree, status };
  }

  it("give way to a story started again in it meanwhile, and end with the removal", async () => {
    const { made, tree, status } = await inReview();
    await keepingCards(tree, async () => {
      made.git(made.main, "worktree", "remove", "--force", tree);
      made.worktree("featra/story-1-again", "story-1");
      await made.write(tree, card("STORY-1", "story", "FEAT-1", "In Progress"));
      expect(await status()).toBe("In Progress");
    });
    expect(await status()).toBe("In Progress");
    await rm(made.file(tree, "STORY-1"));
    expect(await status()).toBe("gone");
  });

  it("are those of every removal of it that runs, also one that began when they were gone", async () => {
    const { tree, status } = await inReview();
    await keepingCards(tree, async () => {
      await rm(join(tree, ".featra"), { recursive: true });
      await keepingCards(tree, async () => expect(await status()).toBe("In Review"));
      expect(await status()).toBe("In Review");
    });
  });
});
