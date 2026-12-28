/**
 * What the Dev Lead is told when a story's PR goes, or went, into another branch than its feature's (BUG-104, BUG-113):
 * to ask the user, never the user's own next step. The user keeps theirs. Real request, merge, auto-merge, scanner and
 * git over a bare remote; GitHub, the chats and the clock are faked.
 */
import { afterEach, expect, it } from "vitest";
import { MERGE_FOR_AGENT, MERGE_MESSAGES, notMergedOf, notMergedSummary } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";

const RELEASE = "release/1";
const { m, w, autoMerge, proven, settled, stopAll } = autoMergeWorld();
const notMerged = (summary: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary },
});

afterEach(stopAll);

async function open() {
  await m.start();
  await proven();
  w.repo.git(w.remote, "branch", RELEASE, FEATURE_BRANCH);
}
async function approved() {
  await m.requests.request(w.repo.main, { story: "STORY-1" }, LEAD);
  m.answer(true);
  return m.noticed(1);
}

it("asks for the user to change the base back, after request_merge", async () => {
  await open();
  await w.gh.change((s) => void (s.prs[0]!.base = RELEASE));
  const why = MERGE_FOR_AGENT.prBase("STORY-1", RELEASE, FEATURE_BRANCH);
  expect(why).toContain("Ask the user to");
  expect(await approved()).toEqual([notMerged(why)]);
});

it("asks for the user to create another PR, after request_merge", async () => {
  await open();
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
  const why = MERGE_FOR_AGENT.prElsewhere("STORY-1", RELEASE);
  expect(why).toContain("Ask the user to");
  expect(await approved()).toEqual([notMerged(why)]);
});

it("asks for the user to create another PR, from auto-merge, while the card keeps the user's words", async () => {
  await open();
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
  await settled(autoMerge());
  const why = MERGE_FOR_AGENT.prElsewhere("STORY-1", RELEASE);
  expect(m.notices).toEqual([notMerged(notMergedSummary(FEATURE_BRANCH, why))]);
  expect(notMergedOf(await w.read())?.reason).toBe(MERGE_MESSAGES.prElsewhere("STORY-1", RELEASE));
});
