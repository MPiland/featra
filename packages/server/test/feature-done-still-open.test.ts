/**
 * BUG-147: a feature that is Done on main while its branch is still the one open in the project. Its card on that branch
 * stays in progress; its review screen says that it merged and what stays to do, and offers nothing more. Real feature
 * end, local API, merge, poller, scanner and git; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type ContainerStatus } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld, PR } from "./feature-end-world.ts";
import { PASS } from "./accepted-world.ts";
import { reviewScreen } from "./feature-review-screen.ts";

const w = featureWorld();
const { approval, clickApprove } = reviewScreen(w);
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();

const STAYS = `${FEATURE_BRANCH} is still open in the project, so its cards stay there. Switch the project to main.`;
const merged = (reason: string | null) => ({ step: "merged", ready: false, reason, base: "main" });

describe.each([
  ["with GitHub", { checks: "ci" as const, yaml: "openFeaturePrs: false\n" }],
  ["without GitHub", { remote: false }],
])("a feature that is Done on main, its branch still open in the project, %s", (_where, options) => {
  /** Main moved up to the feature's branch by hand, the user's Approve marked it Done, and Featra read it again. */
  async function doneWhileOpen() {
    await w.start(options);
    git("merge", "-q", "--ff-only", FEATURE_BRANCH);
    if (git("remote")) git("push", "-q", "origin", "main");
    git("checkout", "-q", FEATURE_BRANCH);
    await w.poll();
    await clickApprove();
    expect(w.onMain().status).toBe("done");
    await w.poll();
  }

  it("says that it merged and what stays to do, until the project is switched to main", async () => {
    await doneWhileOpen();
    expect(w.onFeature().status).toBe("active");
    expect(await approval()).toEqual(merged(STAYS));
    git("checkout", "-q", "main");
    await w.poll();
    expect(await approval()).toEqual(merged(null));
  });

  it("says the same after a restart, and offers no PR", async () => {
    await doneWhileOpen();
    await w.restart();
    expect(await approval()).toEqual(merged(STAYS));
    expect(w.features.prState(w.repo.main, "FEAT-1")?.create ?? false).toBe(false);
  });
});

it("goes by the feature's branch again once that has more than main", async () => {
  await w.start({ remote: false });
  git("merge", "-q", "--ff-only", FEATURE_BRANCH);
  git("checkout", "-q", FEATURE_BRANCH);
  await w.poll();
  await clickApprove();
  await w.poll();
  git("commit", "-q", "--allow-empty", "-m", "More");
  await w.poll();
  expect(await approval()).toMatchObject({ step: "approve" });
});

it("says the same when its PR was merged by the user's Approve", async () => {
  await w.start({ checks: "ci" });
  await w.gh.change((s) => void (s.prs[0]!.checks = PASS));
  git("checkout", "-q", FEATURE_BRANCH);
  await w.poll();
  await clickApprove();
  expect(w.onMain().status).toBe("done");
  await w.poll();
  expect(await approval()).toEqual(merged(STAYS));
});

describe("a feature whose branch main has, while its card there isn't Done", () => {
  it.each<ContainerStatus | "deleted">(["cancelled", "draft", "approved", "deleted"])(
    "isn't called merged: %s",
    async (status) => {
      await w.start({ remote: false });
      git("merge", "-q", "--ff-only", FEATURE_BRANCH);
      if (status === "deleted") await rm(join(w.repo.main, cardPath("FEAT-1")));
      else await w.repo.write(w.repo.main, { ...w.onMain(), status });
      w.repo.commit(w.repo.main, status);
      git("checkout", "-q", FEATURE_BRANCH);
      await w.poll();
      expect(await approval()).toMatchObject({ step: "approve", ready: false });
    },
  );
});

/** Main has it Done, and `folder` has its branch: the project's own folder still has main. */
async function doneApart() {
  await w.start({ remote: false });
  const folder = join(w.repo.root, "apart");
  git("worktree", "add", "-q", folder, FEATURE_BRANCH);
  git("merge", "-q", "--ff-only", FEATURE_BRANCH);
  await w.poll();
  const { remains } = (await clickApprove()) as { remains: string[] };
  await w.poll();
  return { folder, remains };
}

const note = (folder: string) =>
  `${FEATURE_BRANCH} is still open in ${folder}, so its cards stay there. Switch that folder to another branch.`;

describe("a feature that is Done on main, its branch open in another folder", () => {
  it("names that folder, and goes once it is on another branch", async () => {
    const { folder, remains } = await doneApart();
    expect(remains).toEqual([note(folder)]);
    expect(await approval()).toEqual(merged(note(folder)));
    w.repo.git(folder, "switch", "-q", "-c", "other");
    await w.poll();
    expect(await approval()).toEqual(merged(null));
  });

  it("goes once that folder is removed", async () => {
    const { folder } = await doneApart();
    git("worktree", "remove", folder);
    await w.poll();
    expect(await approval()).toEqual(merged(null));
  });
});

it("offers Create PR while only this computer's main has it, which puts the work on GitHub", async () => {
  await w.start({ checks: "ci", yaml: "openFeaturePrs: false\n", gh: { refusesEmpty: true } });
  git("merge", "-q", "--ff-only", FEATURE_BRANCH);
  git("checkout", "-q", FEATURE_BRANCH);
  await w.poll();
  await clickApprove();
  await w.poll();
  const offered = () => w.features.prState(w.repo.main, "FEAT-1")?.create ?? false;
  expect(await approval()).toEqual(merged(STAYS));
  expect(offered()).toBe(true);
  await w.features.createPr(w.repo.main, "FEAT-1");
  await w.settle();
  expect((await w.gh.load()).prs).toMatchObject([{ url: PR, head: FEATURE_BRANCH, base: "main" }]);
  expect(w.features.prState(w.repo.main, "FEAT-1")).toMatchObject({ create: false, note: null });
  expect(await approval()).toEqual(merged(STAYS));

  // GitHub merges it: nothing is left to approve, also after a restart.
  await w.mergedOnGithub();
  await w.poll();
  expect(await approval()).toEqual(merged(STAYS));
  expect(offered()).toBe(false);
  await w.restart();
  await w.poll();
  expect(await approval()).toEqual(merged(STAYS));
});
