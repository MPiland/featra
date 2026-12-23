/**
 * BUG-88: a feature's CI checks that `gh` couldn't read (it ran out of time, or failed) are told from checks that
 * haven't passed, logged, and read again soon rather than after the whole PR interval; so a merge whose checks passed
 * doesn't wait on a stalled read. Real feature end, facts, merge, PR poller, scanner and work-format rules on a real
 * repository; GitHub is the fake `gh` over a bare remote, and the clock is moved by hand.
 */
import { describe, expect, it } from "vitest";
import {
  FEATURE_END_MESSAGES,
  serializeCard,
  toIso,
  uatMergeWith,
  withScenarios,
  withUatResult,
  withUatStarted,
  type Card,
  type Scenario,
  type UatMerge,
} from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { checkRun, type FakeGhState } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld, PR } from "./feature-end-world.ts";

const w = featureWorld();
const ID = "FEAT-1";
const dir = () => w.repo.main;
const SCENARIO: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const MERGING: UatMerge = { state: "merging", base: "main" };
/** The merge after UAT as the Work list and the card show it. */
const shown = () => uatMergeWith(MERGING, w.features.uatRead(dir(), ID));
const waitingOn = (reason: string) => ({ ...MERGING, reason });

/** FEAT-1 accepted at UAT with its PR open, then its CI passed and GitHub as `github` says. */
async function passedWith(github: Partial<FakeGhState>) {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\nopenFeaturePrs: false\n" });
  const at = toIso(w.clock.now());
  const ready = withScenarios(withUatStarted(w.onFeature(), at), [SCENARIO], "session:chat-1", at);
  const passed = withUatResult(ready, 0, SCENARIO.title, "passed", at) as Card;
  await w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(passed));
  await w.poll();
  expect(w.onFeature().pr).toBe(PR);
  expect(shown()).toEqual(waitingOn(FEATURE_END_MESSAGES.pending));
  await w.gh.change((s) => {
    for (const pr of s.prs) pr.checks = [checkRun("SUCCESS")];
    Object.assign(s, github);
  });
}

describe("a feature's checks that couldn't be read (BUG-88)", () => {
  it("says so when gh runs out of time, not that the checks haven't passed, and logs it", async () => {
    // Slower than the limit by far, so the outcome doesn't depend on how busy the PC is.
    await passedWith({ checksDelayMs: 3000 });
    await w.restart(500);
    expect(shown()).toEqual(waitingOn("Couldn't read its checks. Trying again."));
    expect(w.logs).toContainEqual(expect.stringMatching(/^gh pr (view|checks) timed out after 500 ms$/));
    expect(w.logs).toContain("FEAT-1's checks couldn't be read");
    expect(await w.callsOf("pr merge")).toEqual([]);
  });

  it("reads them again 15 seconds later, not after the PR interval, and merges once it can", async () => {
    await passedWith({ checksFail: "error connecting to api.github.com" });
    await w.poll();
    expect(shown()).toEqual(waitingOn("Couldn't read its checks. Trying again."));
    await w.gh.change((s) => {
      delete s.checksFail;
    });
    w.clock.advance(15_000);
    await w.settle();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    expect(w.onMain().status).toBe("done");
  });

  it("says so when the PR itself couldn't be read", async () => {
    await passedWith({ viewFails: "error connecting to api.github.com" });
    await w.poll();
    expect(shown()).toEqual(waitingOn("Couldn't read its checks. Trying again."));
  });
});
