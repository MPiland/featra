/**
 * BUG-97: the last part of opening a PR, once it is on the story's card: sending it the commits made meanwhile. What the
 * card says then, and when the story ends before the push does. The real opening, scanner, git and its hooks; only `gh`,
 * the remote and the clock are stood in for.
 */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { mergedStory } from "@featra/work-format";
import { createCardLane } from "../src/card-lane.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { pushHook } from "./push-hook.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH } from "./story-prs-world.ts";
import { until } from "./until.ts";

// The repository's own pre-push hook must run, also under the pre-commit hook's `-c core.hooksPath`.
withoutInheritedGitConfig();
const w = prWorld();
const ID = "STORY-1";
const PR = "https://github.com/acme/app/pull/14";
const NO = "echo 'the tests failed' >&2; exit 1";
const BY_HAND = "openStoryPrs: false\n";
const theirs = { number: 14, url: PR, head: STORY_BRANCH, base: FEATURE_BRANCH, state: "OPEN" as const };
const note = () => w.prs.prState(w.repo.main, ID)?.note ?? null;
const click = () => w.prs.createPr(w.repo.main, ID);

/** The user opened the story's PR on GitHub, where its branch lacks the story's last commit. */
async function theirsIsBehind() {
  w.repo.git(w.repo.main, "push", "-q", "--no-verify", "origin", `${STORY_BRANCH}:refs/heads/${STORY_BRANCH}`);
  w.repo.commit(w.tree, "More");
  await w.gh.change((s) => void (s.prs = [theirs]));
}

/** STORY-1 in review with such a PR, which Create PR's click puts on its card. */
async function toClick(yaml = "") {
  await w.start({ yaml: `${BY_HAND}${yaml}` });
  await w.move("In Review");
  await theirsIsBehind();
}

it("no longer says why it couldn't open, once the PR is on the card", async () => {
  await w.start();
  const hook = pushHook(w, { body: NO });
  await w.move("In Review");
  expect(note()).toMatch(/^Couldn't send the story's branch to GitHub/);
  await theirsIsBehind();
  hook.hold();
  w.clock.advance(120_000);
  await until(() => hook.count() === 2);
  expect((await w.read()).pr).toBe(PR);
  expect(note()).toBeNull();
  hook.release();
  await w.settle();
});

it("says nothing of a push that failed once the story was merged", async () => {
  await toClick();
  const hook = pushHook(w, { hold: true, body: NO });
  const clicked = click();
  await until(() => hook.count() === 1);
  await w.repo.write(w.tree, mergedStory(await w.read(), FEATURE_BRANCH, "system", w.clock.now().toISOString()));
  hook.release();
  await expect(clicked).resolves.toBeNull();
  await w.settle();
  expect(note()).toBeNull();
});

it("says nothing of a push whose worktree is gone, and the click succeeds", async () => {
  await toClick();
  const github = w.settings.github;
  // Asked once more between the last look at the worktree and the push: a merge removes the worktree then.
  vi.spyOn(w.settings, "github").mockImplementation(async (dir) => {
    if (existsSync(w.repo.file(w.tree, ID)) && (await w.read()).pr) {
      await rm(w.tree, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
    return github(dir);
  });
  await expect(click()).resolves.toBeNull();
  expect(existsSync(w.tree)).toBe(false);
  await w.settle();
  expect(note()).toBeNull();
});

it("says that it couldn't be sent, not that it couldn't be opened, when something else goes wrong", async () => {
  const lane = createCardLane();
  w.prLane = {
    exclusive: async (job) => {
      if ((await w.read()).pr) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
      return lane.exclusive(job);
    },
  };
  await toClick("checksWhere: ci\n");
  await expect(click()).rejects.toThrow(/^Couldn't send the story's branch to GitHub\. /);
  expect((await w.read()).pr).toBe(PR);
});
