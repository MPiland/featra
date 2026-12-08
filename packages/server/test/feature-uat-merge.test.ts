/**
 * STORY-94 AC4 and AC5: a feature the user accepted by passing every UAT scenario has its PR opened and merges to main
 * on its own once CI passes on it, through FEAT-9's merge; while CI fails it stays unmerged, and the Work list says its
 * checks failed. Real feature end, PRs, merge, poller, scanner, card lane and work-format rules on a real repository;
 * GitHub is the fake `gh` over a bare remote, and the clock and the chat manager are faked (feature-end-world.ts).
 */
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  scenariosOf,
  serializeCard,
  toIso,
  withScenarios,
  withUatChecks,
  withUatResult,
  withUatStarted,
  type Card,
  type Scenario,
} from "@featra/work-format";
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

/** FEAT-1 on its branch at UAT with its scenario, then run with `result`, as the UAT run writes it. */
async function runOnBranch(result: "passed" | "failed") {
  const at = toIso(w.clock.now());
  const ready = withScenarios(withUatStarted(w.onFeature(), at), [SCENARIO], "session:chat-1", at);
  const run = withUatResult(ready, 0, SCENARIO.title, result, at) as Card;
  await w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(run));
}

/** FEAT-1's row in the Work list as the server sends it, with its merge as last read. */
async function row() {
  const scan = await w.watches.scan(dir());
  const list = withUatChecks(scan!.list, (id) => w.features.facts(dir(), id));
  return list.epics.flatMap((e) => e.features).find((f) => f.id === ID);
}

describe("STORY-94: the merge after every scenario passed", () => {
  it("opens the feature's PR though feature PRs don't open on their own, and merges it once CI passes", async () => {
    await w.start(ci);
    await runOnBranch("passed");
    await w.poll();
    expect(w.onFeature().pr).toBe(PR);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(w.onMain().status).toBe("active");
    expect((await row())?.uat?.merge).toEqual({ state: "merging", base: "main", reason: FEATURE_END_MESSAGES.pending });

    await checks("SUCCESS");
    await w.poll();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    const done = w.onMain();
    expect(done.status).toBe("done");
    expect(evidenceState(done).accepted).toBe(true);
    expect(scenariosOf(done).map((s) => s.result)).toEqual(["passed"]);
    expect((await row())?.uat?.merge).toEqual({ state: "merged", base: "main" });
  });

  it("stays unmerged while CI fails, saying its checks failed, and merges once it passes", async () => {
    await w.start(ci);
    await runOnBranch("passed");
    await w.poll();
    await checks("FAILURE");
    await w.poll();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.onMain().status).toBe("active");
    expect((await row())?.uat?.merge).toEqual({ state: "failed", base: "main", reason: FEATURE_END_MESSAGES.failed });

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
