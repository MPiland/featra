/**
 * BUG-92: a story whose CI hasn't been read as passing never merges on this computer instead, by Merge or on its own,
 * whatever the reason GitHub can't be used; once GitHub answers, auto-merge carries on without a restart. The real
 * detection, settings, merge and auto-merge on a real repository; the stand-in `gh` goes wrong, and the clock is moved
 * by hand.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { checkRun } from "./fake-gh.ts";
import { comeBack, goWrong, type Trouble } from "./sign-in-trouble.ts";
import { FEATURE_BRANCH } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
const merge = () => m.merges.merge(w.repo.main, "STORY-1");
const checks = (conclusion: string) => w.gh.change((s) => void (s.prs[0]!.checks = [checkRun(conclusion)]));

const UNCHECKED = "Couldn't check GitHub. Try again.";
const SIGN_IN = "Sign in to GitHub first: run gh auth login.";
const INSTALL = "Install the GitHub CLI (gh) and sign in to GitHub first.";
const TROUBLES: [Trouble, string][] = [
  ["signed out", SIGN_IN],
  ["hanging", UNCHECKED],
  ["erroring", UNCHECKED],
  ["not installed", INSTALL],
];

/** Nothing merged, here or on GitHub, and the PR is still open. */
async function expectNotMerged(base: string) {
  expect(m.tip(FEATURE_BRANCH)).toBe(base);
  expect(await w.callsOf("pr merge")).toEqual([]);
  expect((await w.gh.load()).prs[0]?.state).toBe("OPEN");
  expect(m.treeExists()).toBe(true);
}

describe("a story's Merge while GitHub can't be used (BUG-92)", () => {
  it.each(TROUBLES)("doesn't go by this computer's evidence for failed CI with gh %s, and says why", async (t, why) => {
    await m.start({ yaml: "checksWhere: ci\n" });
    await m.verified();
    await checks("FAILURE");
    const base = m.tip(FEATURE_BRANCH);
    await goWrong(t, w.gh, w.detection);
    w.clock.advance(61_000);
    await expect(merge()).rejects.toThrow(why);
    await expectNotMerged(base);

    // CI's failure is read once GitHub answers, and unverifies the story; its pass then lets it merge.
    await comeBack(w.gh, w.detection);
    w.clock.advance(61_000);
    await w.prs.refresh(w.repo.main);
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.notVerified("STORY-1"));
    await checks("SUCCESS");
    await w.prs.refresh(w.repo.main);
    await merge();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
  });

  it("refuses evidence left from before the checks moved to CI, with no PR", async () => {
    await m.start({ yaml: "checksWhere: local\n", gh: { signedIn: false } });
    await m.verified();
    await w.settings.set(w.repo.main, { where: "ci" });
    const base = m.tip(FEATURE_BRANCH);
    await expect(merge()).rejects.toThrow(SIGN_IN);
    expect(m.tip(FEATURE_BRANCH)).toBe(base);
  });

  it("says CI needs the GitHub remote when the project has none", async () => {
    await m.start({ remote: false, yaml: "checksWhere: ci\n" });
    await m.verified();
    await expect(merge()).rejects.toThrow(
      "Its checks run on CI, but the project has no GitHub remote. Add the remote first.",
    );
  });

  it("leaves a PR alone when the project's checks run here but gh is signed out", async () => {
    await m.start({ yaml: "checksWhere: local\n" });
    await m.verified();
    const base = m.tip(FEATURE_BRANCH);
    await goWrong("signed out", w.gh, w.detection);
    w.clock.advance(61_000);
    await expect(merge()).rejects.toThrow(SIGN_IN);
    await expectNotMerged(base);
  });

  it("merges here with a GitHub remote, no PR and its checks here, once gh clearly isn't signed in", async () => {
    await m.start({ yaml: "checksWhere: local\n", gh: { signedIn: false } });
    await m.verified();
    await merge();
    expect(isMerged(onFeature())).toBe(true);
  });

  it("still asks for the PR first with a GitHub remote, its checks here and gh signed in", async () => {
    await m.start({ yaml: "checksWhere: local\nopenStoryPrs: false\n" });
    await m.verified();
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.noPr("STORY-1"));
  });
});

/** The project on GitHub with workflows and no choice of where checks run, so its visibility decides. */
async function byDefault(gh: Parameters<typeof m.start>[0]) {
  await mkdir(join(w.repo.main, ".github", "workflows"), { recursive: true });
  await writeFile(join(w.repo.main, ".github", "workflows", "ci.yml"), "name: ci\n");
  await m.start(gh);
  await m.verified();
}

describe("a story's Merge when it isn't known whether its checks run on CI (BUG-92)", () => {
  it("doesn't go by this computer's evidence while GitHub can't say if the repo is public", async () => {
    await byDefault({ gh: { visibility: "PUBLIC" } });
    await checks("FAILURE");
    await w.gh.change((s) => void delete s.visibility);
    w.clock.advance(61_000);
    await expect(merge()).rejects.toThrow(
      "Couldn't tell if its checks run on CI. Try again, or choose in Project settings.",
    );
    expect(await w.callsOf("pr merge")).toEqual([]);
    await w.gh.change((s) => void (s.visibility = "PUBLIC"));
    w.clock.advance(15_000);
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.stale("STORY-1"));
  });

  it("says to sign in or choose when gh is signed out, and merges here once this computer is chosen", async () => {
    await byDefault({ gh: { visibility: "PUBLIC", signedIn: false } });
    await expect(merge()).rejects.toThrow(
      "Sign in to GitHub (run gh auth login), or choose where checks run in Project settings.",
    );
    await w.settings.set(w.repo.main, { where: "local" });
    await merge();
    expect(isMerged(onFeature())).toBe(true);
  });
});

describe("auto-merge while GitHub can't be used (BUG-92)", () => {
  it.each(TROUBLES)("merges nothing with gh %s, tells no one, and carries on once it can", async (trouble, why) => {
    await m.start({ yaml: "checksWhere: ci\n" });
    await proven();
    await checks("SUCCESS");
    const base = m.tip(FEATURE_BRANCH);
    await goWrong(trouble, w.gh, w.detection);
    w.clock.advance(61_000);
    const auto = autoMerge();
    await settled(auto);
    for (let i = 0; i < 2; i++) {
      w.clock.advance(120_000);
      await settled(auto);
    }
    await expectNotMerged(base);
    expect(m.notices).toEqual([]);
    const logged = why === UNCHECKED ? "Couldn't check GitHub. Trying again." : why;
    expect(m.logs.filter((l) => l.startsWith("STORY-1"))).toEqual([`STORY-1 didn't merge on its own: ${logged}`]);

    await comeBack(w.gh, w.detection);
    w.clock.advance(120_000);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["merged"]);
    stopAll();
  });

  it("tries again 15 seconds after GitHub didn't answer, with nothing else changing", async () => {
    await m.start({ yaml: "checksWhere: ci\n" });
    await proven();
    await checks("SUCCESS");
    await goWrong("erroring", w.gh, w.detection);
    w.clock.advance(61_000);
    const auto = autoMerge();
    await settled(auto);
    await comeBack(w.gh, w.detection);
    w.clock.advance(15_000);
    await auto.idle();
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });
});
