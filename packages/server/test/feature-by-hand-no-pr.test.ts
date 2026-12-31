/**
 * BUG-151: a finished feature whose work GitHub's main has already, brought there by hand, offers no Create PR beside
 * Approve: a PR would have nothing in it. While only this computer's main has it, a PR still brings it to GitHub's. Real
 * feature end, local API, PRs, merge, poller, scanner and git; GitHub, the chats and the clock are faked.
 */
import { describe, expect, it } from "vitest";
import { FEATURE_BRANCH, featureWorld, PR } from "./feature-end-world.ts";
import { reviewScreen } from "./feature-review-screen.ts";

const w = featureWorld();
const { approval } = reviewScreen(w);
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
const offered = () => w.features.prState(w.repo.main, "FEAT-1")?.create ?? false;
const click = () => w.features.createPr(w.repo.main, "FEAT-1");
const started = () => w.start({ checks: "ci", yaml: "openFeaturePrs: false\n", gh: { refusesEmpty: true } });
const pushToMain = () => git("push", "-q", "origin", `${FEATURE_BRANCH}:main`);

describe("Create PR of a finished feature that came to main by hand", () => {
  it("isn't offered beside Approve once GitHub's main has it, and is again once the branch has more", async () => {
    await started();
    expect(offered()).toBe(true);
    pushToMain();
    await w.poll();
    expect(await approval()).toMatchObject({ step: "approve", ready: true });
    expect(offered()).toBe(false);
    await w.commitOn(FEATURE_BRANCH, "more.txt", "more\n");
    await w.poll();
    expect(offered()).toBe(true);
  });

  it("says that there is nothing to put in a PR when it is clicked before Featra read that", async () => {
    await started();
    pushToMain();
    await expect(click()).rejects.toThrow("Couldn't open the PR. There is nothing left to merge on its branch.");
    expect(w.onFeature().pr).toBeNull();
  });

  it("still opens one while only this computer's main has it", async () => {
    await started();
    git("merge", "-q", "--ff-only", FEATURE_BRANCH);
    await w.poll();
    expect(await approval()).toMatchObject({ step: "approve", ready: true });
    expect(offered()).toBe(true);
    await click();
    expect(w.onFeature().pr).toBe(PR);
  });
});
