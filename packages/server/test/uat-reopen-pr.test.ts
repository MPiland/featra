/**
 * STORY-95 review fix: a story a UAT failure reopens after its PR merged is built again under a PR of its own. Real
 * reopen rule, spawn, PR opening and poller, Accept, merge and settle, scanner and card lane on a real repository; GitHub
 * is the fake `gh` over a bare remote, and the chat manager and the clock are faked (story-merge-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  isMerged,
  parseCard,
  reopenedStory,
  storyBranchName,
  withCheckEvidence,
  type Scenario,
} from "@featra/work-format";
import type { StoryPrep } from "../src/chat-stories.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { createStorySpawn } from "../src/story-spawn.ts";
import { FEATURE_BRANCH, LEAD, mergeWorld, SESSION } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const PR_1 = "https://github.com/acme/app/pull/1";
const PR_2 = "https://github.com/acme/app/pull/2";
const failure: Scenario = {
  title: "Sign in",
  steps: ["Open the app"],
  expected: "The home page shows",
  story: "STORY-1",
  result: "failed",
  note: "No home page",
};
const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1"));
const at = () => w.clock.now().toISOString();
const config = async () => (await w.watches.scan(w.repo.main))!.collected.config;

/** The story's session started again on it as the Start button does, its worktree where the first one was. */
function spawner() {
  return createStorySpawn({
    scan: w.watches.scan,
    now: w.clock.now,
    lane: m.lane,
    chats: {
      queuedStory: () => false,
      startStory: async (opts: { prepare: (prep: StoryPrep) => Promise<unknown> }) => {
        const prep = {
          chat: SESSION,
          role: { id: "developer", provider: "claude" },
          settings: { model: "test-model", effort: "medium" },
          spot: { folder: () => w.tree, ignore: null },
        } as unknown as StoryPrep;
        await opts.prepare(prep);
        return { chat: SESSION, queued: false };
      },
    },
  });
}

describe("a story reopened by a UAT failure after its PR merged (review fix)", () => {
  it("is started again, opens a new PR rather than settling on the old one, and merges once accepted", async () => {
    await m.start();
    const acceptance = createStoryAcceptance({ scan: w.watches.scan, now: w.clock.now, lane: m.lane, chats: m.chats });
    await m.verified("Acceptance");
    await acceptance.accept(w.repo.main, "STORY-1");
    await m.merges.merge(w.repo.main, "STORY-1");
    expect(onFeature()).toMatchObject({ status: "Done", pr: PR_1 });

    // The Dev Lead's route_failure reopens it on the feature branch, which isn't checked out.
    const reopened = reopenedStory(onFeature(), failure, await config(), `session:${LEAD}`, at());
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => w.repo.write(tree, reopened), "STORY-1: reopened");
    await w.settle();
    await spawner().start(w.repo.main, "STORY-1");
    const branch = storyBranchName(reopened);
    expect(await w.read()).toMatchObject({ status: "In Progress", branch, pr: null });

    // The fix, into review: its own PR opens, and the old merged one settles nothing.
    await writeFile(join(w.tree, "fix.txt"), "fixed\n");
    w.repo.commit(w.tree, "fix");
    await w.moveOn("In Review");
    expect(await w.read()).toMatchObject({ status: "In Review", pr: PR_2 });
    expect(isMerged(await w.read())).toBe(false);
    expect(m.treeExists()).toBe(true);

    const head = m.tip(branch);
    await w.repo.write(
      w.tree,
      withCheckEvidence(await w.read(), await config(), { passed: true, acs: [], head }, "system", at()),
    );
    await w.settle();
    await w.moveOn("Acceptance");
    await acceptance.accept(w.repo.main, "STORY-1");
    await m.merges.merge(w.repo.main, "STORY-1");
    const merges = await w.callsOf("pr merge");
    expect(merges.map((c) => c[2])).toEqual([PR_1, PR_2]);
    expect(merges[1]).toContain(head);
    const card = onFeature();
    expect(card).toMatchObject({ status: "Done", pr: PR_2 });
    expect(isMerged(card)).toBe(true);
    expect(evidenceState(card)).toMatchObject({ accepted: true, verified: true });
  });
});
