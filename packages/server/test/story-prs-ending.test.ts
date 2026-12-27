/**
 * BUG-97: opening a story's PR and ending the story don't run together, and an Abandon that can't close the story's PR
 * says that it may stay open. The real PR opening, merge, abandon and git, sharing the server's one ending gate; only
 * `gh`, the remote, the chat manager and the clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { ABANDON_MESSAGES, atRisk, CANCELLED, mergedStory, MERGE_MESSAGES } from "@featra/work-format";
import { createCardLane } from "../src/card-lane.ts";
import { gate } from "./gate.ts";
import { moreStories, pushHook } from "./push-hook.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { comeBack, goWrong } from "./sign-in-trouble.ts";
import { abandonWorld, FEATURE_BRANCH, PR, STORY_BRANCH } from "./story-abandon-world.ts";
import { until } from "./until.ts";

// The repository's own pre-push hook must run, also under the pre-commit hook's `-c core.hooksPath`.
withoutInheritedGitConfig();
const a = abandonWorld();
const { m } = a;
const { w } = m;
const ID = "STORY-1";
const BY_HAND = "openStoryPrs: false\n";
const dir = () => w.repo.main;
const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const openPrs = async () => (await w.gh.load()).prs.filter((p) => p.state === "OPEN").map((p) => p.url);

/** STORY-1's ending of `kind` under way until `end` is called. An abandon stops the opening of its PR first, as Abandon does. */
function ending(kind: "merge" | "abandon") {
  const held = gate();
  const over = w.ending.hold(dir(), ID, kind, () => {
    if (kind === "abandon") void w.prs.stopOpening(dir(), ID);
    return held.passed;
  });
  return {
    end: () => {
      held.open();
      return over;
    },
  };
}

/** STORY-1's PR opened on GitHub by a click, and not on its card until `record` is called. */
async function openedNotRecorded() {
  const lane = createCardLane();
  const reached = gate();
  const released = gate();
  w.prLane = {
    ...lane,
    exclusive: async (work) => {
      reached.open();
      await released.passed;
      return lane.exclusive(work);
    },
  };
  await a.start({ yaml: BY_HAND });
  await m.verified();
  const { token } = await a.check();
  const clicked = w.prs.createPr(dir(), ID);
  await reached.passed;
  const record = () => {
    released.open();
    return clicked;
  };
  return { token, record };
}

/** STORY-1 owed a PR, with GitHub back since. */
async function owedOne() {
  await a.start({ gh: { signedIn: false } });
  await m.verified();
  await comeBack(w.gh, w.detection);
}

const expectNoPr = async () => {
  expect(await openPrs()).toEqual([]);
  expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
};

/** STORY-1 with an open PR, and gh signed out since. */
async function signedOut() {
  await a.start();
  await m.verified();
  expect((await w.read()).pr).toBe(PR);
  await goWrong("signed out", w.gh, w.detection);
  w.clock.advance(61_000);
}

/** The next poll's opening, waiting for a merge of STORY-1 that is under way until `end`. */
async function waitingForMerge() {
  await owedOne();
  const merge = ending("merge");
  w.clock.advance(120_000);
  await until(() => w.prs.prOpening(dir(), ID));
  return merge;
}

describe("a story ended while its PR opens (BUG-97)", () => {
  it("is abandoned only once the PR is on its card, so the user is told that it closes", async () => {
    const { token, record } = await openedNotRecorded();
    const abandoned = a.abandon(true, token).catch((err: unknown) => err);
    await record();
    expect(String(await abandoned)).toContain(ABANDON_MESSAGES.changed(ID));
    expect((await w.read()).pr).toBe(PR);
    await w.settle();
    const again = await a.check();
    expect(again.pr).toBe(PR);
    await a.abandon(true, again.token);
    expect(await openPrs()).toEqual([]);
  });

  it("isn't merged meanwhile", async () => {
    const { record } = await openedNotRecorded();
    await expect(m.merges.merge(dir(), ID)).rejects.toThrow(MERGE_MESSAGES.prOpening(ID));
    await record();
    await w.settle();
    expect((await w.read()).pr).toBe(PR);
    expect(w.prs.prOpening(dir(), ID)).toBe(false);
  });
});

describe("a story ended while its branch is being pushed (BUG-97)", () => {
  it("is abandoned at once: the push stops, and nothing of it reaches GitHub", async () => {
    await owedOne();
    const hook = pushHook(w, { hold: true });
    const { token } = await a.check();
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    await a.abandon(true, token);
    expect(w.prs.prOpening(dir(), ID)).toBe(false);
    hook.release();
    await w.settle();
    await expectNoPr();
  });

  it("has no opening left once it is stopped", async () => {
    await owedOne();
    const hook = pushHook(w, { hold: true });
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    await w.prs.stopOpening(dir(), ID);
    expect(w.prs.prOpening(dir(), ID)).toBe(false);
    hook.release();
    await w.settle();
    await expectNoPr();
  });

  it("refuses the Create PR whose push the abandon stopped", async () => {
    await a.start({ yaml: BY_HAND });
    await m.verified();
    const hook = pushHook(w, { hold: true });
    const { token } = await a.check();
    const clicked = w.prs.createPr(dir(), ID).catch((err: unknown) => err);
    await until(() => hook.count() === 1);
    const abandoned = a.abandon(true, token);
    expect(String(await clicked)).toContain(ABANDON_MESSAGES.busy(ID));
    await abandoned;
    await expectNoPr();
  });

  it("isn't merged while a new try after a failed one is under way", async () => {
    await a.start();
    const hook = pushHook(w, { body: "exit 1" });
    await m.verified();
    expect(w.prs.prComing(dir(), ID)).toBe(false);
    hook.hold();
    w.clock.advance(120_000);
    await until(() => w.prs.prOpening(dir(), ID));
    await expect(m.merges.merge(dir(), ID)).rejects.toThrow(MERGE_MESSAGES.prOpening(ID));
    hook.release();
    await w.settle();
    expect((await w.read()).pr).toBe(PR);
  });
});

describe("a PR owed while its story ends (BUG-97)", () => {
  it("isn't opened during an abandon, by itself or by a click, and is once the abandon has failed", async () => {
    await owedOne();
    const abandon = ending("abandon");
    await nextPoll();
    await expect(w.prs.createPr(dir(), ID)).rejects.toThrow(ABANDON_MESSAGES.busy(ID));
    await expectNoPr();
    await abandon.end();
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
  });

  it("waits for a merge under way, and holds up no other story's", async () => {
    await owedOne();
    await moreStories(w);
    await w.settle();
    const merge = ending("merge");
    w.clock.advance(120_000);
    // Both are opened after it had its turn.
    await until(() => w.prs.prState(dir(), "STORY-3")?.status?.state === "open");
    expect(await openPrs()).toHaveLength(2);
    expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
    expect(w.prs.prOpening(dir(), ID)).toBe(true);
    await merge.end();
    await w.settle();
    expect(await openPrs()).toHaveLength(3);
    expect((await w.read()).pr).not.toBeNull();
  });

  it("is dropped when an abandon starts as it opens", async () => {
    const merge = await waitingForMerge();
    await merge.end();
    const abandon = ending("abandon");
    await w.settle();
    await expectNoPr();
    expect(w.prs.prState(dir(), ID)?.note ?? null).toBeNull();
    await abandon.end();
  });

  it("isn't opened for a story merged here just before", async () => {
    const merge = await waitingForMerge();
    const at = w.clock.now().toISOString();
    await w.repo.write(w.tree, mergedStory(await w.read(), FEATURE_BRANCH, "system", at));
    await merge.end();
    await w.settle();
    await expectNoPr();
    expect((await w.read()).pr).toBeNull();
  });
});

describe("abandoning a story with a PR while signed out (BUG-97)", () => {
  it.each([true, false])(
    "warns that the PR may stay open, and says so again, though git deleted its branch (kept: %s)",
    async (keep) => {
      await signedOut();
      const warning = await a.check();
      expect(warning).toMatchObject({ pr: null, prLeft: PR, remotes: ["origin"] });
      expect(atRisk(warning)).toBe(true);
      const { remains } = await a.abandon(keep, warning.token);
      expect(remains).toContain(`PR #1 may still be open on GitHub. Close it there: ${PR}`);
      expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
      expect(await openPrs()).toEqual([PR]);
      expect(a.cardOn(FEATURE_BRANCH)?.status).toBe(keep ? CANCELLED : undefined);
    },
  );

  it("asks again when GitHub is back before the user confirms, as the PR closes then", async () => {
    await signedOut();
    const { token } = await a.check();
    await comeBack(w.gh, w.detection);
    w.clock.advance(61_000);
    await expect(a.abandon(true, token)).rejects.toThrow(ABANDON_MESSAGES.changed(ID));
    const again = await a.check();
    expect(again).toMatchObject({ pr: PR, prLeft: null });
    const { remains } = await a.abandon(true, again.token);
    expect(remains.join(" ")).not.toContain("may still be open");
    expect(await openPrs()).toEqual([]);
  });
});
