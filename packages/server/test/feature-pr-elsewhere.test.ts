/**
 * BUG-113: a feature's PR that someone pointed at another branch on GitHub. While it is open, nothing merges it there:
 * not Merge to main, Approve, nor the merge after UAT. Merged there, the feature isn't Done, its card and the Inbox say
 * where the PR went, and Create PR opens another into main, only on the user's click. An Accept given stays, and the
 * feature is Done once main has its work, however it got there. Real feature end, PRs, merge, poller, Inbox item,
 * scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, isMerged, OUTSIDE_COPY, PR_STAGE_COPY } from "@featra/work-format";
import { FEATURE_PR_REFUSALS } from "../src/feature-end.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { mergeOn } from "./bare-remote.ts";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld, PR } from "./feature-end-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const ID = "FEAT-1";
const RELEASE = "release/1";
const PR2 = "https://github.com/acme/app/pull/2";
const GH_DOWN = "error connecting to api.github.com";
const m = FEATURE_END_MESSAGES;
const WENT = PR_STAGE_COPY.featureElsewhere(RELEASE, "main");
const dir = () => w.repo.main;
const merge = () => w.features.merge(dir(), ID);
const approve = () => w.features.approve(dir(), ID);
const merges = async () => (await w.callsOf("pr merge")).length;
const has = (cwd: string, ref: string) => w.repo.git(cwd, "ls-tree", "--name-only", ref).includes("feature.txt");
const items = () => w.outside.watch(() => {}).items;
const base = (branch: string) => w.gh.change((s) => void (s.prs[0]!.base = branch));
const pass = () => w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")])));

/** FEAT-1 is finished, its PR open into main with CI passing; GitHub also has `RELEASE`. */
async function begin({ accepted = false, yaml = "" } = {}) {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml });
  w.remoteGit("branch", RELEASE, "main");
  if (accepted) await w.acceptOnBranch();
  await w.settle();
  await pass();
  await w.poll();
}
/** Someone points the PR at `RELEASE` and merges it there. */
async function mergedElsewhere() {
  await base(RELEASE);
  mergeOn(w.repo.git, w.remote, RELEASE, FEATURE_BRANCH);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
  await w.poll();
}
/** Main has nothing of FEAT-1: neither its record as Done nor its work, here or on GitHub. */
function notDone() {
  expect(w.onMain().status).toBe("active");
  expect(isMerged(w.onMain())).toBe(false);
  expect(has(dir(), "main")).toBe(false);
  expect(has(w.remote, "main")).toBe(false);
}
function done() {
  expect(w.onMain().status).toBe("done");
  expect(evidenceState(w.onMain()).accepted).toBe(true);
  expect(has(dir(), "main")).toBe(true);
}
const shownAs = (reason: string) => ({ mergeable: false, blocked: reason });

describe("a feature's open PR into another branch", () => {
  const why = m.prBase(RELEASE, "main");

  it("isn't merged by Merge to main, which says to change its base back, and merges after that", async () => {
    await begin({ accepted: true });
    await base(RELEASE);
    await expect(merge()).rejects.toThrow(why);
    await w.poll();
    expect(w.features.mergeState(dir(), ID)).toEqual(shownAs(why));
    expect(await merges()).toBe(0);
    expect(has(w.remote, RELEASE)).toBe(false);
    notDone();
    await base("main");
    await merge();
    done();
  });

  it("isn't merged by Approve, whose Accept stays", async () => {
    await begin();
    await base(RELEASE);
    await expect(approve()).rejects.toThrow(why);
    expect(await merges()).toBe(0);
    expect(has(w.remote, RELEASE)).toBe(false);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    notDone();
  });

  it("isn't merged after UAT, which merges by itself once the base is main again", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\n" });
    w.remoteGit("branch", RELEASE, "main");
    await passUat(w);
    await w.poll();
    await base(RELEASE);
    await pass();
    await w.poll();
    expect(await merges()).toBe(0);
    expect(w.features.uatRead(dir(), ID)?.facts).toMatchObject({ pr: "retargeted", prInto: RELEASE });
    notDone();
    await base("main");
    await w.poll();
    done();
  });

  it("isn't merged while GitHub doesn't say which branch it goes into", async () => {
    await begin({ accepted: true });
    await w.gh.change((s) => void (s.baseless = true));
    await expect(merge()).rejects.toThrow(m.prUnreadClick);
    await w.poll();
    expect(w.features.mergeState(dir(), ID)).toEqual(shownAs(m.prUnread));
    expect(await merges()).toBe(0);
    notDone();
  });

  it("isn't merged when its base changes between the checks and the merge", async () => {
    await begin({ accepted: true });
    // The merge's own checks have read the PR; its base changes just before the merge reads it again.
    w.beforeLane = () => base(RELEASE);
    await expect(merge()).rejects.toThrow(why);
    expect(await merges()).toBe(0);
    notDone();
  });
});

describe("a feature's PR merged into another branch", () => {
  const why = m.prElsewhere(RELEASE, "main");

  /** The card and the Inbox say where it went, and Create PR is offered. */
  function said() {
    expect(w.features.prState(dir(), ID)).toMatchObject({ elsewhere: RELEASE, create: true, note: null });
    expect(w.features.mergeState(dir(), ID)).toEqual(shownAs(why));
    expect(items()).toMatchObject([{ story: ID, notes: [WENT, OUTSIDE_COPY.elsewhereNext] }]);
  }

  it("isn't Done though it was accepted, and says where the PR went", async () => {
    await begin({ accepted: true });
    await mergedElsewhere();
    notDone();
    said();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    await expect(merge()).rejects.toThrow(why);
    notDone();
  });

  it("isn't Done by Approve, and is once main has the other branch", async () => {
    await begin();
    await mergedElsewhere();
    said();
    await expect(approve()).rejects.toThrow(why);
    await w.poll();
    notDone();
    said();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    mergeOn(w.repo.git, w.remote, "main", RELEASE);
    await w.poll();
    done();
    expect(items()).toEqual([]);
    expect(w.features.prState(dir(), ID)).toBeUndefined();
  });

  it("isn't Done when its base changed while Featra merged it", async () => {
    await begin({ accepted: true });
    await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
    await expect(merge()).rejects.toThrow(why);
    await w.settle();
    expect(has(w.remote, RELEASE)).toBe(true);
    notDone();
    said();
  });

  it("isn't Done when its base changed while Featra merged it after UAT", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\n" });
    w.remoteGit("branch", RELEASE, "main");
    await passUat(w);
    await w.poll();
    await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
    await pass();
    await w.poll();
    notDone();
    await w.poll();
    notDone();
    said();
    expect(await merges()).toBe(1);
  });

  it("isn't taken as Done, nor as merged elsewhere, when its PR can't be read after the merge", async () => {
    await begin({ accepted: true });
    await w.gh.change((s) => void (s.atMerge = { base: RELEASE, viewFails: GH_DOWN }));
    await expect(merge()).rejects.toThrow(m.prUnreadClick);
    notDone();
  });

  it("is Done when its PR can't be read after the merge but main has the work", async () => {
    await begin({ accepted: true });
    await w.gh.change((s) => void (s.atMerge = { viewFails: GH_DOWN }));
    // As after any merge on GitHub: the commit with its Done card is only here yet.
    await expect(merge()).resolves.toEqual({ remains: [SETTLE_NOTES.ahead("main", 1)] });
    done();
  });

  it("says the same after a restart, and stays dismissed once dismissed", async () => {
    await begin({ accepted: true });
    await mergedElsewhere();
    await w.restart();
    await w.poll();
    notDone();
    said();
    await w.outside.dismiss(dir(), ID);
    await w.poll();
    expect(items()).toEqual([]);
    await w.restart();
    await w.poll();
    expect(items()).toEqual([]);
    expect(w.features.prState(dir(), ID)).toMatchObject({ elsewhere: RELEASE, create: true });
  });

  it("gets another PR into main on the click only, which merges as usual", async () => {
    await begin({ accepted: true, yaml: "openFeaturePrs: true\n" });
    await mergedElsewhere();
    await w.poll();
    expect((await w.gh.load()).prs).toHaveLength(1);
    await w.features.createPr(dir(), ID);
    await w.settle();
    const { prs } = await w.gh.load();
    expect(prs[1]).toMatchObject({ base: "main", head: FEATURE_BRANCH, state: "OPEN" });
    expect(w.onFeature().pr).toBe(PR2);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(w.features.prState(dir(), ID)?.elsewhere).toBeUndefined();
    expect(items()).toEqual([]);
    await expect(w.features.createPr(dir(), ID)).rejects.toThrow(FEATURE_PR_REFUSALS.hasPr);
    await pass();
    await w.poll();
    await merge();
    done();
    expect(w.onMain().pr).toBe(PR2);
  });

  it("says why another PR couldn't open, and keeps offering it", async () => {
    await begin({ accepted: true });
    await mergedElsewhere();
    await w.gh.change((s) => void (s.createFails = "HTTP 500"));
    await expect(w.features.createPr(dir(), ID)).rejects.toThrow(/Couldn't open/);
    await w.settle();
    expect(w.onFeature().pr).toBe(PR);
    const shown = w.features.prState(dir(), ID);
    expect(shown).toMatchObject({ elsewhere: RELEASE, create: true });
    expect(shown?.note).toMatch(/Couldn't open/);
  });

  it("is Done once the user merges its branch into main on this computer", async () => {
    await begin({ accepted: true });
    await mergedElsewhere();
    w.repo.git(dir(), "merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
    await w.poll();
    done();
    expect(items()).toEqual([]);
  });

  it("waits for Approve once main has the work, with nothing in the Inbox", async () => {
    await begin();
    await mergedElsewhere();
    mergeOn(w.repo.git, w.remote, "main", RELEASE);
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(items()).toEqual([]);
    expect(w.features.mergeState(dir(), ID)).toMatchObject({ mergeable: true, landed: true });
    await approve();
    done();
  });

  it("stays not Done when main has only an earlier part of its work", async () => {
    await begin({ accepted: true });
    await mergedElsewhere();
    await w.commitOn(FEATURE_BRANCH, "later.txt", "later\n");
    mergeOn(w.repo.git, w.remote, "main", RELEASE);
    await w.poll();
    expect(w.onMain().status).toBe("active");
    said();
  });

  it("isn't judged while main can't be read from GitHub", async () => {
    await begin({ accepted: true });
    await base(RELEASE);
    mergeOn(w.repo.git, w.remote, RELEASE, FEATURE_BRANCH);
    await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
    const url = w.repo.git(dir(), "remote", "get-url", "origin").trim();
    w.repo.git(dir(), "remote", "set-url", "origin", url.replace("app.git", "gone.git"));
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(items()).toEqual([]);
    expect(w.features.mergeState(dir(), ID)).toEqual(shownAs(m.prUnread));
    w.repo.git(dir(), "remote", "set-url", "origin", url);
    await w.poll();
    said();
  });
});
