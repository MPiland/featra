/**
 * BUG-114: abandoning a story while signed out of GitHub, whose PR was merged into another branch than its feature's.
 * That branch can't be known then, so no copy of a remote's branch fetched earlier is trusted to keep the story's
 * commits unless the remote still has that branch. Real abandon, scanner, store and git over a bare remote; GitHub,
 * the chats and the clock are faked.
 */
import { expect, it } from "vitest";
import { mergeOn } from "./bare-remote.ts";
import { goWrong } from "./sign-in-trouble.ts";
import { abandonWorld, FEATURE_BRANCH, PR, STORY_BRANCH } from "./story-abandon-world.ts";

const RELEASE = "release/1";
const a = abandonWorld();
const { m } = a;
const { w } = m;
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
const named = (warning: { unpushed: string[] }) => warning.unpushed.some((line) => line.endsWith(" work"));

/** STORY-1's PR was merged into `RELEASE`, which was fetched here since; then gh was signed out. */
async function signedOut() {
  await a.start();
  await m.verified();
  w.repo.git(w.remote, "branch", RELEASE, FEATURE_BRANCH);
  mergeOn(w.repo.git, w.remote, RELEASE, STORY_BRANCH);
  await w.gh.change((s) => void Object.assign(s.prs[0]!, { base: RELEASE, state: "MERGED" }));
  git("fetch", "-q", "origin");
  await goWrong("signed out", w.gh, w.detection);
  w.clock.advance(61_000);
}

it("warns of its commits when the other branch is gone from GitHub, though a copy of it is still here", async () => {
  await signedOut();
  w.repo.git(w.remote, "branch", "-D", RELEASE);
  const warning = await a.check();
  expect(warning).toMatchObject({ pr: null, prLeft: PR });
  expect(named(warning)).toBe(true);
  expect(git("rev-parse", "--verify", `refs/remotes/origin/${RELEASE}`)).toMatch(/^[0-9a-f]+$/);
  // Confirmed with that warning, it goes all the same.
  await a.abandon(true, warning.token);
  expect(a.treeExists()).toBe(false);
});

it("doesn't warn of them while GitHub still has the other branch, also when it moved on since", async () => {
  await signedOut();
  expect((await a.check()).unpushed).toEqual([]);
  mergeOn(w.repo.git, w.remote, RELEASE, FEATURE_BRANCH);
  expect((await a.check()).unpushed).toEqual([]);
});

it("warns of them when the other branch was moved back on GitHub since it was fetched", async () => {
  await signedOut();
  w.repo.git(w.remote, "update-ref", `refs/heads/${RELEASE}`, FEATURE_BRANCH);
  expect(named(await a.check())).toBe(true);
});

it("warns of them when GitHub's branches can't be read", async () => {
  await signedOut();
  git("remote", "set-url", "origin", `${git("remote", "get-url", "origin")}-away`);
  expect(named(await a.check())).toBe(true);
});
