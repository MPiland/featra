/**
 * BUG-160: GitHub comes back while Featra is looking at a feature whose PR it merged. The look that missed it is
 * followed by another soon, as one that GitHub didn't answer at all is, and not a whole interval later. Real feature
 * end, PRs, merge, approvals, poller, scanner and git over a bare remote; GitHub, the chats and the clock are faked
 * (feature-end-world.ts).
 */
import { expect, it } from "vitest";
import { evidenceState } from "@featra/work-format";
import { UNREAD_RETRY_MS } from "../src/pr-poller.ts";
import { checkRun } from "./fake-gh.ts";
import { featureWorld } from "./feature-end-world.ts";

const w = featureWorld();
const url = (to: string) => w.repo.git(w.repo.main, "remote", "set-url", "origin", to);

/** FEAT-1 is finished and accepted, and GitHub merged its PR. */
async function merged() {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "prRefreshMinutes: 60\n" });
  await w.acceptOnBranch();
  await w.settle();
  await w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")])));
  await w.mergedOnGithub();
}
/** Moves the clock on by `ms`, and lets the look that starts finish. */
async function later(ms: number) {
  await w.features.idle();
  w.clock.advance(ms);
  await w.settle();
}
const interval = 60 * 60_000;

async function doneSoon() {
  expect(w.onMain().status).toBe("active");
  await later(UNREAD_RETRY_MS);
  expect(w.onMain().status).toBe("done");
  expect(evidenceState(w.onMain()).accepted).toBe(true);
}

it("looks again soon when GitHub didn't tell of the merge at first, and did later in the same look", async () => {
  await merged();
  await w.gh.change((s) => void (s.viewFails = "error connecting to api.github.com"));
  const asked = (await w.callsOf("pr view")).length;
  w.onGit = async () => {
    if ((await w.callsOf("pr view")).length === asked) return;
    w.onGit = null;
    await w.gh.change((s) => void delete s.viewFails);
  };
  await later(interval);
  expect(w.onGit).toBeNull();
  await doneSoon();
});

it("looks again soon when GitHub told of the merge, but main couldn't be fetched from it", async () => {
  await merged();
  url(w.remote.replace("app.git", "gone.git"));
  await later(interval);
  url(w.remote);
  expect(w.onMain().status).toBe("active");
  await doneSoon();
});
