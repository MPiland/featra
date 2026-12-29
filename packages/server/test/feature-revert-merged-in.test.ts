/**
 * BUG-124: main's revert of a merged feature gets into the feature's branch, as when its Dev Lead merges main in. The
 * revert takes the card back too, with the PR and the Accept, and the branch has none of the work, or only some. What
 * was reverted is remembered outside the branch, so the feature still waits for the user, and Create PR brings back all
 * of it. Real feature end, PRs, merge, poller, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts).
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES } from "@featra/work-format";
import { card } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const blocked = () => w.features.mergeState(r.dir(), ID)?.blocked;
const prs = async () => (await w.gh.load()).prs;

/** FEAT-1 was merged on GitHub and reverted there, and Featra said so. */
async function reverted() {
  await r.begin();
  r.revertOnGithub(await w.mergedOnGithub());
  await w.poll();
}

describe("main's revert merged into the feature's branch", () => {
  it.each([
    { what: "and nothing since", later: false },
    { what: "and a new commit since", later: true },
  ])("opens no PR by itself, $what, and Create PR brings all of it back", async ({ later }) => {
    await reverted();
    await r.mergeMainIn();
    if (later) await w.commitOn(FEATURE_BRANCH, "late.txt", "later\n");
    await w.settle();
    await w.poll();
    expect(await prs()).toHaveLength(1);
    expect(blocked()).toBe(m.reverted("main", false, true));
    expect(w.features.prState(r.dir(), ID)).toMatchObject({ create: true, reverted: "sure" });
    r.stillOpen();

    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
    const files = ["feature.txt", ...(later ? ["late.txt"] : []), "more.txt"];
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(files);
    await r.pass();
    await w.poll();
    r.stillOpen();
    await w.features.approve(r.dir(), ID);
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(files);
  });

  it("isn't Done while main lacks some of the work, with the card put back", async () => {
    await reverted();
    await r.commitOnGithub("feature.txt", "something else\n");
    await r.mergeMainIn({ card: true });
    await w.settle();
    await w.poll();
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", false, true));
  });

  it("never merges less than all of it, with the card put back and one file written again", async () => {
    await reverted();
    await r.mergeMainIn({ card: true });
    await w.commitOn(FEATURE_BRANCH, "feature.txt", "written again\n");
    await w.settle();
    await w.poll();
    await expect(r.createPr()).rejects.toThrow(m.bringBackConflicts("main", "feature.txt"));
    expect(await prs()).toHaveLength(1);
    r.stillOpen();
  });
});

describe("what is remembered of a revert", () => {
  it("holds for a feature merged by hand, without a PR, and Create PR brings all of it back", async () => {
    await r.begin({ yaml: "openFeaturePrs: false\n" });
    // Merged, pushed and reverted before Featra reads any of it, and then its branch goes on.
    r.git("merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
    r.git("push", "-q", "origin", "main");
    r.revertOnGithub(w.tip("main"));
    r.git("pull", "-q", "--ff-only", "origin", "main");
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", false, true));
    await r.mergeMainIn();
    await w.commitOn(FEATURE_BRANCH, "late.txt", "later\n");
    await w.settle();
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", false, true));
    expect(await prs()).toHaveLength(0);
    await r.createPr();
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(["feature.txt", "late.txt", "more.txt"]);
  });

  it("still opens no PR by itself once that is lost", async () => {
    await reverted();
    await r.mergeMainIn();
    await w.commitOn(FEATURE_BRANCH, "late.txt", "later\n");
    await rm(join(r.dir(), ".git", "featra", "reverted.json"));
    await w.restart();
    await w.poll();
    expect(await prs()).toHaveLength(1);
    r.stillOpen();
    // Main's history says so, and not an error on the way.
    expect(w.logs.filter((l) => l.includes("couldn't be read"))).toEqual([]);
  });

  it("starts anew when main reverts it a second time, and tells the Dev Lead of each once", async () => {
    await reverted();
    await r.createPr();
    expect(blocked()).not.toBe(m.reverted("main", false, true));
    r.revertOnGithub(await w.mergedOnGithub(1));
    await w.poll();
    await w.restart();
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", false, true));
    expect(r.told()).toHaveLength(2);
    await r.createPr();
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(["feature.txt", "more.txt"]);
    expect(await prs()).toHaveLength(3);
  });

  it("stays in the list as reverted when main's own card is only approved", async () => {
    await w.repo.write(r.dir(), card("FEAT-1", "feature", null, "approved", { title: "Ship it" }));
    w.repo.commit(r.dir(), "approved");
    await r.begin({ started: true });
    r.revertOnGithub(await w.mergedOnGithub());
    r.git("pull", "-q", "--ff-only", "origin", "main");
    await w.poll();
    expect(w.onMain().status).toBe("approved");
    expect(blocked()).toBe(m.reverted("main", false, true));
    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
  });
});
