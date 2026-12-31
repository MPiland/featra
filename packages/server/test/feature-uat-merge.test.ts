/**
 * STORY-94 AC4 and AC5: a feature the user accepted by passing every UAT scenario has its PR opened and merges to main
 * on its own once CI passes on it, through FEAT-9's merge; while CI fails it stays unmerged, and the Work list and its
 * card say its checks failed. A merge that fails says why; one that leaves the feature's branch checked out says it
 * merged and what stays to do. Real feature end, PRs, merge, poller, scanner, card lane, UAT service, the local API's
 * Work and card watches and work-format rules on a real repository; GitHub is the fake `gh` over a bare remote, and the
 * clock, the chat manager and the socket are faked (feature-end-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  scenariosOf,
  serializeCard,
  toIso,
  withScenarios,
  withUatResult,
  withUatStarted,
  type Card,
  type CardView,
  type Scenario,
  type WorkList,
} from "@featra/work-format";
import type { Connection } from "../src/api-types.ts";
import { createWatchApi } from "../src/api-watch.ts";
import { createWorkApi } from "../src/api-work.ts";
import { createCardLane } from "../src/card-lane.ts";
import type { CopyActions } from "../src/copy-actions.ts";
import { MERGE_NOTES } from "../src/feature-merge-notes.ts";
import { createUat } from "../src/uat-service.ts";
import { cardPath } from "./card-repo.ts";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld, PR } from "./feature-end-world.ts";

const w = featureWorld();
const ID = "FEAT-1";
const dir = () => w.repo.main;
const SCENARIO: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const ci = { gh: { prs: [], next: 1 }, checks: "ci" as const, yaml: "uat: true\nopenFeaturePrs: false\n" };
const checks = (conclusion: string) =>
  w.gh.change((s) => {
    for (const pr of s.prs) pr.checks = [checkRun(conclusion)];
  });

/** FEAT-1 at UAT with its scenario, as the Tester's save leaves it. */
const ready = (card: Card) => {
  const at = toIso(w.clock.now());
  return withScenarios(withUatStarted(card, at), [SCENARIO], "session:chat-1", at);
};

/** FEAT-1 on its branch at UAT with its scenario, then run with `result`, as the UAT run writes it. */
async function runOnBranch(result: "passed" | "failed") {
  const run = withUatResult(ready(w.onFeature()), 0, SCENARIO.title, result, toIso(w.clock.now())) as Card;
  await w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(run));
}

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});
const connection = {
  push: () => {},
  keep: (_: number, stop: () => void) => void stops.push(stop),
  unwatch: () => false,
} as Connection;
const prs = { prState: () => undefined, decorate: (_: string, list: WorkList) => list };

/** FEAT-1's merge on its Work row, as the local API sends the Work list. */
async function row() {
  const work = createWorkApi({
    watches: w.watches,
    allowed: w.allowed,
    copies: {} as CopyActions,
    prs,
    features: w.features,
    allow: (d) => d,
    project: () => dir(),
  });
  const list = (await work("work.watch", { dir: dir() }, 1, connection)) as WorkList;
  return list.epics.flatMap((e) => e.features).find((f) => f.id === ID)?.uat?.merge;
}

/** FEAT-1's merge on its card, as the local API sends the card pane's view. */
async function onCard() {
  const watch = createWatchApi({
    watches: w.watches,
    allowed: w.allowed,
    checks: { checksFor: () => undefined },
    prs,
    features: w.features,
    card: () => [dir(), ID],
  });
  const view = (await watch("card.watch", { dir: dir(), id: ID }, 2, connection)) as CardView | null;
  return view?.uat?.merge;
}

/** The merge as both the Work row and the card say it. */
const shown = async () => ({ row: await row(), card: await onCard() });
const both = <T>(merge: T) => ({ row: merge, card: merge });

describe("STORY-94: the merge after every scenario passed", () => {
  it("opens the feature's PR though feature PRs don't open on their own, and merges it once CI passes", async () => {
    await w.start(ci);
    await runOnBranch("passed");
    await w.poll();
    expect(w.onFeature().pr).toBe(PR);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(w.onMain().status).toBe("active");
    expect(await row()).toEqual({ state: "merging", base: "main", reason: FEATURE_END_MESSAGES.pending });

    await checks("SUCCESS");
    await w.poll();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    const done = w.onMain();
    expect(done.status).toBe("done");
    expect(evidenceState(done).accepted).toBe(true);
    expect(scenariosOf(done).map((s) => s.result)).toEqual(["passed"]);
    expect(await row()).toEqual({ state: "merged", base: "main" });
    expect(await shown()).toEqual(both({ state: "merged", base: "main" }));
  });

  it("stays unmerged while CI fails, saying its checks failed, and merges once it passes", async () => {
    await w.start(ci);
    await runOnBranch("passed");
    await w.poll();
    await checks("FAILURE");
    await w.poll();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.onMain().status).toBe("active");
    expect(await row()).toEqual({ state: "failed", base: "main", reason: FEATURE_END_MESSAGES.failed });
    expect(await shown()).toEqual(both({ state: "failed", base: "main", reason: FEATURE_END_MESSAGES.failed }));

    await checks("SUCCESS");
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });

  it("leaves a feature whose scenario failed alone: no PR, no merge", async () => {
    await w.start(ci);
    await runOnBranch("failed");
    await checks("SUCCESS");
    await w.poll();
    expect(w.onFeature().pr).toBeNull();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.onMain().status).toBe("active");
  });
});

describe("STORY-94 review: a merge after UAT that can't finish says why", () => {
  it("says why GitHub refused the merge while it still waits, and merges once GitHub takes it", async () => {
    await w.start(ci);
    await runOnBranch("passed");
    await w.poll();
    await w.gh.change((s) => {
      s.mergeFails = "Base branch was modified.";
    });
    await checks("SUCCESS");
    await w.poll();
    expect(w.onMain().status).toBe("active");
    const why = "Couldn't merge the PR: base branch was modified.";
    expect(await shown()).toEqual(both({ state: "merging", base: "main", reason: why }));

    await w.gh.change((s) => {
      delete s.mergeFails;
    });
    await w.poll();
    expect(w.onMain().status).toBe("done");
    expect(await shown()).toEqual(both({ state: "merged", base: "main" }));
  });

  it("says why git couldn't make the merge in plain words, and logs git's own line (BUG-106)", async () => {
    await w.start({ remote: false, yaml: "uat: true\n" });
    await runOnBranch("passed");
    // Git makes no commit for someone with no name.
    w.repo.git(dir(), "config", "user.name", "");
    await w.poll();
    expect(w.onMain().status).toBe("active");
    const merge = await row();
    expect(merge).toMatchObject({ state: "merging", base: "main" });
    expect(merge?.reason).toMatch(/^Git couldn't do its part\. It said: [^]*empty ident name/);
    expect(merge?.reason).not.toContain("git commit-tree failed");
    expect(await onCard()).toEqual(merge);
    expect(w.logs).toContainEqual(
      expect.stringMatching(/^FEAT-1 didn't merge after UAT: git commit-tree failed: [^]*empty ident name/),
    );

    w.repo.git(dir(), "config", "user.name", "Test");
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });

  it("with the feature's branch checked out, says it merged and to switch to main, which nothing stops", async () => {
    await w.start(ci);
    // The user's project is on the feature's branch, where the Tester's scenarios were written to its card.
    w.repo.git(dir(), "switch", "-q", FEATURE_BRANCH);
    await writeFile(join(dir(), cardPath(ID)), serializeCard(ready(w.onFeature())));
    await w.settle();
    const uat = createUat({
      scan: w.watches.scan,
      observe: w.watches.observe,
      allowed: w.allowed,
      lane: createCardLane(),
      now: w.clock.now,
      chats: {
        start: async () => "chat-2",
        send: () => {},
        list: () => [],
        open: async () => {},
        dirOf: () => null,
        ready: async () => {},
      },
      tools: async () => true,
      log: () => {},
    });
    await uat.result({ dir: dir(), id: ID, scenario: 0, title: SCENARIO.title, result: "passed" });
    uat.close();
    await uat.idle();
    await w.poll();
    await checks("SUCCESS");
    await w.poll();
    expect(w.onMain().status).toBe("done");
    const note = MERGE_NOTES.checkedOut(FEATURE_BRANCH, "main");
    expect(await shown()).toEqual(both({ state: "merged", base: "main", reason: note }));

    expect(w.repo.git(dir(), "status", "--porcelain")).toBe("");
    w.repo.git(dir(), "switch", "-q", "main");
    await w.poll();
    expect(await shown()).toEqual(both({ state: "merged", base: "main" }));
  });
});
