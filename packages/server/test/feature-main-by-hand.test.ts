/**
 * BUG-139: a finished feature that someone brought to main by hand, without a pull request. Its review screen says so,
 * and Approve only marks it Done; it never is without the user's Accept. Real feature end, local API, merge, poller,
 * scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, GITHUB_NEEDS } from "@featra/work-format";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { FEATURE_BRANCH, featureWorld, type FeatureStartOptions } from "./feature-end-world.ts";
import { reviewScreen } from "./feature-review-screen.ts";
import { comeBack, goWrong } from "./sign-in-trouble.ts";

const w = featureWorld();
const { approval, clickApprove, clickMerge } = reviewScreen(w);
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
const accepted = () => evidenceState(w.onMain()).accepted;
const pushToMain = () => git("push", "-q", "origin", `${FEATURE_BRANCH}:main`);
const HERE: FeatureStartOptions = { remote: false };
const GITHUB: FeatureStartOptions = { checks: "ci", yaml: "openFeaturePrs: false\n" };

/** Main, here and on GitHub, moves up to the feature's branch. */
function movedUp() {
  git("merge", "-q", "--ff-only", FEATURE_BRANCH);
  if (git("remote")) git("push", "-q", "origin", "main");
}

const CHECK = "main already has its commits. Check that its work is still there, then click";
const offered = {
  step: "approve",
  ready: true,
  reason: null,
  base: "main",
  note: `${CHECK} Approve to mark it Done.`,
};
const offeredAgain = { ...offered, step: "merge", note: `${CHECK} Merge to main to mark it Done.` };

describe.each([
  ["on GitHub", GITHUB, [SETTLE_NOTES.ahead("main", 1)]],
  ["without GitHub", HERE, []],
])("a finished feature that main was moved up to by hand, %s", (_where, options, remains) => {
  it("waits for the user's Approve, which says what it does and marks it Done", async () => {
    await w.start(options);
    movedUp();
    await w.poll();
    expect(await approval()).toEqual(offered);
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(accepted()).toBe(false);
    const tip = w.tip("main");
    expect(await clickApprove()).toMatchObject({ remains });
    expect(w.onMain().status).toBe("done");
    expect(accepted()).toBe(true);
    // Only the card is committed, on what main had.
    expect(w.parents(w.repo.main, "main")).toEqual([tip]);
    expect(git("diff", "--name-only", tip, "main")).toBe(".featra/cards/FEAT-1-card.md");
    await w.poll();
    expect(await approval()).toMatchObject({ step: "merged" });
    expect(w.notices).toEqual([]);
  });

  it("is offered the same once main went on", async () => {
    await w.start(options);
    movedUp();
    await writeFile(join(w.repo.main, "own.txt"), "own\n");
    w.repo.commit(w.repo.main, "Main's own");
    await w.poll();
    expect(await approval()).toEqual(offered);
    await clickApprove();
    expect(w.onMain().status).toBe("done");
  });

  it("waits for the user's click also when they had accepted it, which commits only the Done card", async () => {
    await w.start(options);
    await w.acceptOnBranch();
    movedUp();
    await w.poll();
    expect(await approval()).toEqual(offeredAgain);
    await w.poll();
    expect(w.onMain().status).toBe("active");
    const tip = w.tip("main");
    expect(await clickMerge()).toEqual({ remains });
    expect(w.onMain().status).toBe("done");
    expect(accepted()).toBe(true);
    expect(w.parents(w.repo.main, "main")).toEqual([tip]);
    expect(git("diff", "--name-only", tip, "main")).toBe(".featra/cards/FEAT-1-card.md");
    expect(w.notices).toEqual([]);
  });

  it("isn't Done by itself when its files were deleted since and only its changelog line was kept", async () => {
    await w.start(options);
    await w.commitOn(FEATURE_BRANCH, "CHANGELOG.md", "feature\n");
    await w.acceptOnBranch();
    movedUp();
    git("rm", "-q", "feature.txt");
    w.repo.commit(w.repo.main, "Take it out");
    if (git("remote")) git("push", "-q", "origin", "main");
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    // Featra can't tell, so it asks the user to look.
    expect(await approval()).toEqual(offeredAgain);
  });
});

it("says that GitHub is needed while the project's checks run there and the user is signed out", async () => {
  await w.start(GITHUB);
  await goWrong("signed out", w.gh, w.detection);
  movedUp();
  await w.poll();
  expect(await approval()).toMatchObject({ ready: false, reason: GITHUB_NEEDS.signIn.waiting });
  await comeBack(w.gh, w.detection);
  await w.poll();
  expect(await approval()).toEqual(offered);
});

it("says that main is still to be sent when GitHub's main lacks the feature", async () => {
  await w.start(GITHUB);
  git("merge", "-q", "--ff-only", FEATURE_BRANCH);
  await w.poll();
  expect(await approval()).toEqual(offered);
  const { remains } = (await clickApprove()) as { remains: string[] };
  expect(remains).toEqual([SETTLE_NOTES.ahead("main", 2)]);
  expect(w.onMain().status).toBe("done");
});

it("is finished by a later read when main has a local change in the way of the card at the click", async () => {
  await w.start(HERE);
  movedUp();
  await w.poll();
  await w.repo.write(w.repo.main, { ...w.onMain(), title: "Changed here" });
  await w.settle();
  await clickApprove();
  expect(w.onMain().status).toBe("active");
  git("checkout", "--", ".featra");
  await w.poll();
  expect(w.onMain().status).toBe("done");
  expect(accepted()).toBe(true);
});

it("says to click again when an accepted one couldn't be marked Done, as no later read does it", async () => {
  await w.start(GITHUB);
  await w.acceptOnBranch();
  movedUp();
  await w.poll();
  w.beforeLane = async () => void git("remote", "set-url", "origin", join(w.repo.root, "github.com", "gone.git"));
  expect(await clickMerge()).toEqual({ remains: ["Couldn't mark it Done. Try again."] });
  expect(w.onMain().status).toBe("active");
});

describe("a finished feature that was pushed to GitHub's main by hand", () => {
  it("is offered Approve before this computer has that main, which it then gets", async () => {
    await w.start(GITHUB);
    pushToMain();
    await w.poll();
    expect(await approval()).toEqual(offered);
    expect(w.onMain().status).toBe("active");
    await clickApprove();
    expect(w.onMain().status).toBe("done");
    expect(git("ls-tree", "--name-only", "main", "feature.txt")).toBe("feature.txt");
  });
});
