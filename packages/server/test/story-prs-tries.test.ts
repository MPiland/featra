/**
 * BUG-97: a push that hangs or fails. One that hangs holds up nothing else, and ends at its limit; Featra's own asks
 * nobody anything; and one that failed waits longer before each new try, as each runs the project's pre-push hook. The
 * real poller, settings, git and its hooks; only `gh`, the remote and the clock are stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heldStory } from "@featra/work-format";
import { pushHook, moreStories } from "./push-hook.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { comeBack, goWrong } from "./sign-in-trouble.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { TEST_PROCESS_LIMIT_MS, until } from "./until.ts";

// The repository's own pre-push hook must run, also under the pre-commit hook's `-c core.hooksPath`.
withoutInheritedGitConfig();
const w = prWorld();
const PR = "https://github.com/acme/app/pull/1";
const NO = "echo 'the tests failed' >&2; exit 1";
const prOf = (id = "STORY-1") => w.prs.prState(w.repo.main, id);
const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const polls = async (times: number) => {
  for (let i = 0; i < times; i++) await nextPoll();
};

describe("a push that hangs (BUG-97)", () => {
  it("doesn't hold up the reads of the project's PRs", async () => {
    const theirs = "https://github.com/acme/app/pull/14";
    const pr = { number: 14, url: theirs, head: "featra/story-2-more", base: FEATURE_BRANCH, state: "OPEN" as const };
    await w.start({ gh: { prs: [pr], next: 15 } });
    await moreStories(w, { pr: theirs });
    await w.settle();
    const hook = pushHook(w, { hold: true });
    await w.repo.write(w.tree, storyCard("In Review"));
    await until(() => hook.count() === 1);
    await w.gh.change((s) => void (s.prs[0]!.isDraft = true));
    await w.prs.refresh(w.repo.main);
    await w.prs.refresh(w.repo.main);
    expect(prOf("STORY-2")?.status?.state).toBe("draft");
    expect(prOf()?.opening).toBe(true);
    hook.release();
    await w.settle();
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/15");
  });

  it("has the project's other stories wait their turn, so its hooks don't run side by side", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.move("In Review");
    await moreStories(w);
    await w.settle();
    const hook = pushHook(w, { hold: true });
    await comeBack(w.gh, w.detection);
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    const looks = (await w.callsOf("pr list")).length;
    for (let i = 0; i < 3; i++) await w.prs.refresh(w.repo.main);
    // A second round would have read the project before these scans, and marked STORY-2 as opening before it looked.
    for (let i = 0; i < 2; i++) await w.watches.scan(w.repo.main);
    expect(prOf("STORY-2")?.opening).toBe(false);
    expect((await w.callsOf("pr list")).length).toBe(looks);
    expect(hook.count()).toBe(1);
    hook.release();
    await until(() => prOf("STORY-3")?.status?.state === "open");
    expect(hook.count()).toBe(3);
  });

  it("is ended at its limit, and the card says so", async () => {
    await w.start({ limits: { askMs: TEST_PROCESS_LIMIT_MS, pushMs: 50 } });
    pushHook(w, { hold: true });
    await w.move("In Review");
    expect(prOf()?.note).toBe("Couldn't send the story's branch to GitHub: it took more than 50 ms.");
    expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
  });

  it("is ended at its limit after the user's click too, so the story can be merged", async () => {
    await w.start({ yaml: "openStoryPrs: false\n", limits: { askMs: TEST_PROCESS_LIMIT_MS, pushMs: 50 } });
    pushHook(w, { hold: true });
    await w.move("In Review");
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow("it took more than 50 ms.");
    expect(w.prs.prOpening(w.repo.main, "STORY-1")).toBe(false);
  });
});

describe("a prompt for a sign-in (BUG-97)", () => {
  // Whatever the shell that runs the tests has set.
  beforeEach(() => void vi.stubEnv("GCM_INTERACTIVE", "auto"));
  afterEach(() => void vi.unstubAllEnvs());

  const QUIET = ["GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=never", "GIT_ASKPASS=", "SSH_ASKPASS_REQUIRE=never"];

  it("can't come from what Featra sends by itself", async () => {
    await w.start();
    const hook = pushHook(w);
    await w.move("In Review");
    expect(hook.env()).toEqual(expect.arrayContaining(QUIET));
  });

  it("still can from the user's click", async () => {
    await w.start({ yaml: "openStoryPrs: false\n" });
    const hook = pushHook(w);
    await w.move("In Review");
    await w.prs.createPr(w.repo.main, "STORY-1");
    expect(hook.env()).toContain("GCM_INTERACTIVE=auto");
  });
});

/** STORY-1 whose push the project's hook refused, at once and at 2, 4 and 8 minutes; the next is at 16. */
async function refused() {
  await w.start();
  const hook = pushHook(w, { body: NO });
  await w.move("In Review");
  await polls(5);
  expect(hook.count()).toBe(4);
  expect(prOf()?.note).toMatch(/^Couldn't send the story's branch to GitHub/);
  return hook;
}

describe("a push that fails again and again (BUG-97)", () => {
  it("waits longer before each new try of the same commit", async () => {
    const hook = await refused();
    await polls(2);
    expect(hook.count()).toBe(4);
    await nextPoll();
    expect(hook.count()).toBe(5);
  });

  it("is tried at the next poll when the story has a new commit", async () => {
    const hook = await refused();
    w.repo.commit(w.tree, "Fixed");
    hook.set("");
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
  });

  it("is tried at the next poll once GitHub is usable again", async () => {
    const hook = await refused();
    await goWrong("signed out", w.gh, w.detection);
    await nextPoll();
    await comeBack(w.gh, w.detection);
    await nextPoll();
    expect(hook.count()).toBe(5);
  });

  it("is tried at once when the story comes back to review", async () => {
    const hook = await refused();
    const before = hook.count();
    await w.move("In Progress");
    expect(hook.count()).toBe(before);
    await w.move("In Review");
    expect(hook.count()).toBe(before + 1);
  });

  it("is tried at the next poll once the story is off hold", async () => {
    const hook = await refused();
    const at = w.clock.now().toISOString();
    await w.repo.write(w.tree, heldStory(await w.read(), true, "user", at));
    await nextPoll();
    expect(hook.count()).toBe(4);
    expect(prOf()?.note ?? null).toBeNull();
    await w.repo.write(w.tree, heldStory(await w.read(), false, "user", at));
    await w.settle();
    await nextPoll();
    expect(hook.count()).toBe(5);
  });

  it("goes on saying why while Featra tries again", async () => {
    const hook = await refused();
    w.repo.commit(w.tree, "Fixed");
    hook.hold();
    w.clock.advance(120_000);
    await until(() => hook.count() === 5);
    expect(prOf()?.opening).toBe(false);
    expect(prOf()?.note).toMatch(/^Couldn't send the story's branch to GitHub/);
    hook.release();
    await w.settle();
    expect((await w.read()).pr).toBe(PR);
  });

  it("starts afresh after Create PR", async () => {
    const hook = await refused();
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow("Couldn't send the story's branch");
    expect(hook.count()).toBe(5);
    await nextPoll();
    expect(hook.count()).toBe(6);
  });

  it("asks GitHub less and less about a PR the user closed", async () => {
    await w.start({ yaml: "openStoryPrs: false\n", status: "In Review" });
    const headSha = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    const pr = { number: 14, url: "https://github.com/acme/app/pull/14", head: STORY_BRANCH, base: FEATURE_BRANCH };
    await w.gh.change((s) => void (s.prs = [{ ...pr, state: "CLOSED", headSha }]));
    await w.settings.set(w.repo.main, { openStoryPrs: true });
    await polls(9);
    // At 2, 4, 6, 10 and 18 minutes, two lists each.
    expect((await w.callsOf("pr list")).length).toBe(10);
  });
});
