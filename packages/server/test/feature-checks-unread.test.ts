/**
 * BUG-88: a feature's CI checks that `gh` couldn't read (it ran out of time, or failed) are told from checks that
 * haven't passed, logged, and read again soon rather than after the whole PR interval; so a merge whose checks passed
 * doesn't wait on a stalled read. A PR with no checks yet is read: it waits for them. Real feature end, facts, merge, PR poller, scanner and work-format rules on a real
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
const UNREAD = "Couldn't read its checks. Trying again.";
const DOWN = "error connecting to api.github.com";
/** What the log says of gh and of the reads of FEAT-1's checks. */
const reads = () => w.logs.filter((l) => /^gh |checks couldn't be read/.test(l));

/** GitHub answers again; 15 seconds later the checks are read again. */
async function backAfter15s() {
  await w.gh.change((s) => {
    delete s.checksFail;
    delete s.failFrom;
    delete s.headlessFrom;
  });
  w.clock.advance(15_000);
  await w.settle();
}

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

  it("says so when the PR came without its head commit, and merges once it has one", async () => {
    await passedWith({ headlessFrom: 1 });
    await w.poll();
    expect(shown()).toEqual(waitingOn(UNREAD));
    expect(reads()).toEqual(["FEAT-1's checks couldn't be read: GitHub gave no head commit"]);
    await backAfter15s();
    expect(w.onMain().status).toBe("done");
  });

  it("logs why once, not at every read, and again when it changes", async () => {
    await passedWith({ checksFail: DOWN });
    for (let i = 0; i < 3; i++) await w.poll();
    const failed = ["gh pr checks exited 1", "FEAT-1's checks couldn't be read"];
    expect(reads()).toEqual(failed);
    await w.gh.change((s) => {
      delete s.checksFail;
      for (const pr of s.prs) pr.checks = [checkRun(null)];
    });
    for (let i = 0; i < 2; i++) await w.poll();
    expect(shown()).toEqual(waitingOn(FEATURE_END_MESSAGES.pending));
    expect(reads()).toEqual([...failed, "gh pr checks answered again"]);
    await w.gh.change((s) => {
      s.checksFail = DOWN;
    });
    for (let i = 0; i < 2; i++) await w.poll();
    expect(reads()).toEqual([...failed, "gh pr checks answered again", ...failed]);
  });
});

/** The next read of the facts passes; then `command` fails from the `nth` call of it on. */
async function failingFrom(command: "pr view" | "pr checks", nth: number) {
  await passedWith({});
  const before = (await w.callsOf(command)).length;
  await w.gh.change((s) => {
    s.failFrom = { [command]: before + nth };
  });
  await w.poll();
  // The read that failed is the merge's own: none came after it.
  expect(await w.callsOf(command)).toHaveLength(before + nth);
  expect(await w.callsOf("pr merge")).toEqual([]);
  expect(w.logs).toContain(`FEAT-1 didn't merge after UAT: ${UNREAD}`);
  expect(shown()).toEqual(waitingOn(UNREAD));
}

describe("a merge after UAT whose own read fails (BUG-88)", () => {
  it("reads again 15 seconds later when it couldn't read the checks", async () => {
    await failingFrom("pr checks", 2);
    await backAfter15s();
    expect(w.onMain().status).toBe("done");
  });

  it("says it couldn't read them, and reads again soon, when it couldn't read the PR", async () => {
    // The poller's read, the facts', the merge's facts', then the merge's last look at the PR.
    await failingFrom("pr view", 4);
    await backAfter15s();
    expect(w.onMain().status).toBe("done");
  });

  it("does the same when the PR came without its head commit", async () => {
    await passedWith({});
    const before = (await w.callsOf("pr view")).length;
    await w.gh.change((s) => {
      s.headlessFrom = before + 4;
    });
    await w.poll();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(shown()).toEqual(waitingOn(UNREAD));
    await backAfter15s();
    expect(w.onMain().status).toBe("done");
  });
});

describe("a feature's PR with no checks yet (BUG-88 review)", () => {
  it.each([
    ["the repo requires none", undefined],
    ["the repo requires one that hasn't started", ["ci"]],
  ])("waits for them, as read, when %s", async (_, required) => {
    await passedWith({});
    await w.gh.change((s) => {
      for (const pr of s.prs) Object.assign(pr, { checks: [], required });
    });
    await w.poll();
    expect(shown()).toEqual(waitingOn(FEATURE_END_MESSAGES.pending));
    expect(reads()).toEqual([]);
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.onMain().status).toBe("active");
    await w.gh.change((s) => {
      for (const pr of s.prs) pr.checks = [checkRun("SUCCESS")];
    });
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });
});
