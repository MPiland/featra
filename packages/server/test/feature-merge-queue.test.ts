/**
 * A feature whose PR GitHub doesn't merge at once: with a merge queue `gh pr merge` succeeds once the PR is queued, with
 * nothing merged yet (BUG-113). It is Done only once GitHub merged it or main has its work, with the user's Accept. Real
 * feature end, PRs, merge, poller, approvals, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts).
 */
import { expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, isMerged } from "@featra/work-format";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const ID = "FEAT-1";
const queued = FEATURE_END_MESSAGES.prQueuedClick("main");
const dir = () => w.repo.main;

/** FEAT-1 is finished, its PR open with CI passing, on a repository with a merge queue. */
async function begin(accepted: boolean, uat = false) {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: uat ? "uat: true\n" : "" });
  if (uat) await passUat(w);
  else if (accepted) await w.acceptOnBranch();
  await w.settle();
  await w.poll();
  await w.gh.change((s) => {
    s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")]));
    s.atMerge = { queued: true };
  });
  await w.poll();
}
function notDone() {
  expect(w.onMain().status).toBe("active");
  expect(isMerged(w.onMain())).toBe(false);
}
function done() {
  expect(w.onMain().status).toBe("done");
  expect(isMerged(w.onMain())).toBe(true);
  expect(evidenceState(w.onMain()).accepted).toBe(true);
}

it("isn't Done by Merge to main while its PR is only queued, and is once GitHub merged it", async () => {
  await begin(true);
  await expect(w.features.merge(dir(), ID)).rejects.toThrow(queued);
  await w.poll();
  notDone();
  await w.mergedOnGithub();
  await w.poll();
  done();
});

it("keeps the Approve of a queued one without a commit, which would take it out of the queue, over a restart", async () => {
  await begin(false);
  const tip = w.tip(FEATURE_BRANCH);
  await expect(w.features.approve(dir(), ID)).rejects.toThrow(queued);
  await w.poll();
  notDone();
  expect(w.tip(FEATURE_BRANCH)).toBe(tip);
  await w.restart();
  await w.poll();
  notDone();
  await w.mergedOnGithub();
  await w.poll();
  done();
});

it("waits after UAT while its PR is only queued, saying so, and is Done by itself once GitHub merged it", async () => {
  await begin(true, true);
  await w.poll();
  notDone();
  expect(w.features.uatRead(dir(), ID)).toMatchObject({ error: FEATURE_END_MESSAGES.prQueued });
  await w.mergedOnGithub();
  await w.poll();
  done();
});

it("is Done when GitHub still calls its PR open but main has the work", async () => {
  await begin(true);
  // Once Featra judged it: before, main having moved on would stop the merge.
  w.beforeLane = async () => {
    await w.mergedOnGithub();
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
  };
  await expect(w.features.merge(dir(), ID)).resolves.toMatchObject({ remains: expect.any(Array) });
  done();
});
