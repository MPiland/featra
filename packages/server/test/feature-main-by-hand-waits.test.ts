/**
 * BUG-139: when a finished feature that main got by hand is not to be finished yet. It is never Done on a main without
 * its work, nor while GitHub has more of it, and its Dev Lead isn't told to merge main in. Real feature end, local API,
 * merge, poller, scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  doneFeature,
  evidenceState,
  FEATURE_END_MESSAGES,
  GITHUB_NEEDS,
  serializeCard,
  toIso,
} from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { checkRun } from "./fake-gh.ts";
import { fastCommit } from "./fast-commit.ts";
import { FEATURE_BRANCH, featureWorld, type FeatureStartOptions } from "./feature-end-world.ts";
import { ID, revertedWorld } from "./feature-reverted-world.ts";
import { reviewScreen } from "./feature-review-screen.ts";
import { goWrong } from "./sign-in-trouble.ts";

const w = featureWorld();
const r = revertedWorld(w);
const { approval, clickApprove, clickMerge } = reviewScreen(w);
const m = FEATURE_END_MESSAGES;
const GITHUB: FeatureStartOptions = { checks: "ci", yaml: "openFeaturePrs: false\n" };
const pushToMain = () => r.git("push", "-q", "origin", `${FEATURE_BRANCH}:main`);
const upHere = () => r.git("merge", "-q", "--ff-only", FEATURE_BRANCH);
const outcomes = () => w.notices.map((n) => n.notice.outcome);

it("isn't Done by itself when GitHub's main was set back since this computer last read it", async () => {
  await w.start(GITHUB);
  await w.acceptOnBranch();
  const before = w.remoteGit("rev-parse", "main");
  // The push leaves GitHub's main as last read here with the feature.
  pushToMain();
  w.remoteGit("update-ref", "refs/heads/main", before);
  await w.poll();
  await w.poll();
  r.stillOpen();
  expect(w.tip("main")).toBe(before);
  expect(await approval()).toMatchObject({ step: "merge", ready: false, reason: m.noPr });
});

it("isn't Done by a click when GitHub's main is set back as it goes in", async () => {
  await w.start(GITHUB);
  const before = w.remoteGit("rev-parse", "main");
  pushToMain();
  await w.poll();
  w.beforeLane = async () => void w.remoteGit("update-ref", "refs/heads/main", before);
  await expect(clickApprove()).rejects.toThrow(m.moved("main"));
  expect(w.onMain().status).toBe("active");
  expect(w.tip("main")).toBe(before);
});

it.each([false, true])("says so when its branch moves during the click (accepted: %s)", async (accepted) => {
  await w.start(GITHUB);
  if (accepted) await w.acceptOnBranch();
  pushToMain();
  await w.poll();
  // Once the click has read the branch and fetches main, the Dev Lead commits.
  w.beforeLane = async () => {
    w.onGit = async (args) => {
      if (!args.includes("fetch")) return;
      w.onGit = null;
      fastCommit(r.dir(), { branch: FEATURE_BRANCH, files: { "late.txt": "late\n" } });
    };
  };
  await expect(accepted ? clickMerge() : clickApprove()).rejects.toThrow(
    `${FEATURE_BRANCH} moved meanwhile. Merge again.`,
  );
  r.stillOpen();
  // The click's Accept stands, so Merge to main is the button that does it again.
  expect(evidenceState(w.onFeature()).accepted).toBe(true);
  // No later read makes it Done, not even once main has the late commit too.
  await w.poll();
  r.stillOpen();
  pushToMain();
  await w.poll();
  r.stillOpen();
});

it("says GitHub is needed, and tells nobody to merge main in, once main went on while signed out", async () => {
  await w.start(GITHUB);
  await goWrong("signed out", w.gh, w.detection);
  upHere();
  await writeFile(join(r.dir(), "own.txt"), "own\n");
  w.repo.commit(r.dir(), "Main's own");
  await w.poll();
  expect(await approval()).toMatchObject({ ready: false, reason: GITHUB_NEEDS.signIn.waiting });
  expect(outcomes()).toEqual([]);
});

it("waits for main here when GitHub's main has it Done, and tells nobody to merge main in", async () => {
  await w.start(GITHUB);
  await w.acceptOnBranch();
  const at = toIso(w.clock.now());
  const done = serializeCard(doneFeature(w.onFeature(), FEATURE_BRANCH, "main", null, "system", at));
  pushToMain();
  const settled = fastCommit(w.remote, { branch: "main", files: { [cardPath(ID)]: done } });
  r.git("fetch", "-q", "origin");
  upHere();
  const here = w.tip("main");
  await w.poll();
  expect((await approval())?.reason).toBe("main on GitHub already has it Done. Bring main up to date here.");
  await expect(r.merge()).rejects.toThrow("Bring main up to date here.");
  expect(outcomes()).toEqual([]);
  // Nothing is committed beside the Done card that is there.
  expect([w.tip("main"), w.remoteGit("rev-parse", "main")]).toEqual([here, settled]);
});

it.each([false, true])("waits while GitHub has a later commit of its branch (accepted: %s)", async (accepted) => {
  await w.start(GITHUB);
  if (accepted) await w.acceptOnBranch();
  r.git("push", "-q", "origin", FEATURE_BRANCH);
  fastCommit(w.remote, { branch: FEATURE_BRANCH, files: { "late.txt": "late\n" } });
  upHere();
  r.git("push", "-q", "origin", "main");
  await w.poll();
  expect(await approval()).toMatchObject({ ready: false, reason: m.remoteAhead(FEATURE_BRANCH) });
  r.stillOpen();
});

it.each([false, true])("goes by its open PR while only main here has it (accepted: %s)", async (accepted) => {
  await r.begin({ accepted });
  await w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("FAILURE")])));
  upHere();
  await w.poll();
  expect(await approval()).toMatchObject({ ready: false, reason: m.failed });
  r.stillOpen();
});
