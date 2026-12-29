/**
 * BUG-124: a feature the user accepted was merged into main, and main reverted it before Featra marked it Done. It
 * stays open and says so, nothing merges it or opens its PR by itself, and its Dev Lead is told once. What isn't a
 * revert, or isn't clear, is in feature-not-reverted.test.ts. Real feature end, PRs, merge, poller, Inbox item, scanner and git
 * over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, OUTSIDE_COPY, PR_STAGE_COPY, revertedNotice } from "@featra/work-format";
import { FEATURE_BRANCH, featureWorld, LEAD } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const pull = () => r.git("pull", "-q", "--ff-only", "origin", "main");
const { blocked } = r;

describe("a merged feature that main reverted before it was Done", () => {
  // Every shape after every pull is in feature-reverts.test.ts.
  it.each([
    { shape: "merged, before a pull", act: () => w.mergedOnGithub(), pulled: false },
    { shape: "squash-merged, after a pull of the merge alone", act: r.squashedOnGithub, pulled: true },
  ])("stays open and says why: $shape", async ({ act, pulled }) => {
    await r.begin();
    const merge = await act();
    if (pulled) pull();
    r.revertOnGithub(merge);
    await w.poll();
    await w.poll();
    r.stillOpen();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(blocked()).toBe(m.reverted("main", false, true));
    await expect(r.merge()).rejects.toThrow(m.reverted("main", false, true));
    expect(w.features.prState(r.dir(), ID)).toMatchObject({ create: true, reverted: "sure" });
    const notes = [PR_STAGE_COPY.featureReverted("main", false, true)];
    expect(r.items()).toMatchObject([{ story: ID, kind: OUTSIDE_COPY.reverted(ID, "main", false), notes }]);
    expect(w.notices.filter((n) => n.notice.outcome === "reverted")).toEqual([
      { chat: LEAD, notice: { story: ID, outcome: "reverted", summary: revertedNotice("main", false, true) } },
    ]);
  });

  it("stays open over a restart, and nothing merges or opens a PR by itself", async () => {
    await r.begin({ yaml: "openFeaturePrs: true\n" });
    r.revertOnGithub(await w.mergedOnGithub());
    await w.poll();
    await w.restart();
    await w.poll();
    r.stillOpen();
    expect(r.told()).toHaveLength(1);
    expect(blocked()).toBe(m.reverted("main", false, true));
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect((await w.gh.load()).prs).toHaveLength(1);
  });

  it("refuses Approve with that reason, and its Accept stays", async () => {
    await r.begin({ accepted: false });
    r.revertOnGithub(await w.mergedOnGithub());
    pull();
    await w.poll();
    await expect(w.features.approve(r.dir(), ID)).rejects.toThrow(m.reverted("main", false, true));
    await w.poll();
    r.stillOpen();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
  });

  it("isn't merged after UAT", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\n" });
    await passUat(w);
    await w.settle();
    r.revertOnGithub(await w.mergedOnGithub());
    await r.pass();
    await w.poll();
    r.stillOpen();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.features.uatRead(r.dir(), ID)?.facts).toMatchObject({ pr: "reverted" });
  });

  it("stays open when the revert lands while Featra is marking it Done", async () => {
    await r.begin();
    const merge = await w.mergedOnGithub();
    w.beforeLane = async () => void r.revertOnGithub(merge);
    await w.poll();
    expect(w.beforeLane).toBeNull();
    r.stillOpen();
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", false, true));
  });

  it("stays open in a project without GitHub, and Merge to main says why", async () => {
    await r.begin({ remote: false, checks: "local" });
    r.git("merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
    r.git("revert", "--no-edit", "-m", "1", "HEAD");
    const main = w.tip("main");
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", false, false));
    await expect(r.merge()).rejects.toThrow(m.reverted("main", false, false));
    // It has no PR, and its card says so too, with the way that works here.
    expect(w.features.prState(r.dir(), ID)).toMatchObject({ create: false, reverted: "sure" });
    expect(r.told()).toEqual([revertedNotice("main", false, false)]);
    expect(w.tip("main")).toBe(main);
    r.stillOpen();
  });

  it("says so too when its later commits were merged into main by hand, and brings all of it back", async () => {
    await r.begin();
    r.revertOnGithub(await w.mergedOnGithub());
    await w.commitOn(FEATURE_BRANCH, "late.txt", "later\n");
    await w.poll();
    pull();
    r.git("merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
    r.git("push", "-q", "origin", "main");
    await w.poll();
    r.stillOpen();
    expect(r.files(r.dir(), "main")).toEqual(["late.txt"]);
    expect(blocked()).toBe(m.reverted("main", false, true));
    await r.createPr();
    expect(r.files(r.dir(), FEATURE_BRANCH)).toEqual(["feature.txt", "late.txt", "more.txt"]);
    expect(w.onFeature().pr).toBe(PR2);
  });

  it("is Done by itself, with the user's Accept, once main has the work again", async () => {
    await r.begin();
    const merge = await w.mergedOnGithub();
    r.revertOnGithub(merge);
    await w.poll();
    r.stillOpen();
    r.onGithubMain(merge, "Put it back");
    await w.poll();
    expect(w.onMain().status).toBe("done");
    expect(evidenceState(w.onMain()).accepted).toBe(true);
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "more.txt"]);
  });
});
