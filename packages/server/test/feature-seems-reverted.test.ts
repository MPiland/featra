/**
 * BUG-124: a feature that seems reverted stays open, whatever Featra commits to its branch and main gets in other files.
 * Main got the feature by moving up to its branch by hand, and took its files out in other words. Real feature end,
 * Approve, PRs, merge, poller, scanner and git over a bare remote; GitHub, the chats and the clock are faked.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  serializeCard,
  toIso,
  withScenarios,
  withUatResult,
  withUatStarted,
  type Card,
} from "@featra/work-format";
import { card, cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld, type FeatureStartOptions } from "./feature-end-world.ts";
import { ID, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const SEEMS = FEATURE_END_MESSAGES.reverted("main", true, false);
const SCENARIO = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const at = () => toIso(w.clock.now());
const onBranch = (next: Card) => w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(next));
const side = () => r.commitOnGithub("side.txt", "side\n");

/** Someone pushes the branch to main, and there takes the feature's files out; `more` runs in between. */
async function movedOut(more: () => void = () => {}) {
  r.git("push", "-q", "origin", `${FEATURE_BRANCH}:main`);
  more();
  r.takeOutOnGithub(["feature.txt", "more.txt"], "Move them to another repository");
  r.git("pull", "-q", "--ff-only", "origin", "main");
  await w.poll();
}

/** All that the user and the Dev Lead can do next, with CI passing; what was refused. */
async function goOn(): Promise<string[]> {
  const refused: string[] = [];
  const tried = (step: Promise<unknown>) => step.catch((err: Error) => void refused.push(err.message));
  await w.poll();
  await tried(r.createPr());
  await r.mergeMainIn();
  r.git("push", "-q", "origin", FEATURE_BRANCH);
  await w.settle();
  await r.pass();
  await w.poll();
  await tried(r.merge());
  await w.poll();
  return refused;
}

const approve = () => expect(w.features.approve(r.dir(), ID)).rejects.toThrow(SEEMS);
async function begin(options: FeatureStartOptions = {}) {
  await r.begin({ accepted: false, startOnly: true, ...options });
}

beforeEach(async () => {
  await w.repo.write(r.dir(), card(ID, "feature", null, "approved", { title: "Ship it" }));
  w.repo.commit(r.dir(), "approved");
});

describe("a feature that seems reverted, once the user approved it", () => {
  it.each(["before", "after"])("stays open when main got a file of its own %s that", async (when) => {
    await begin();
    await movedOut(when === "before" ? side : undefined);
    await approve();
    if (when === "after") side();
    const refused = await goOn();
    r.stillOpen();
    expect(refused).toEqual([SEEMS, SEEMS]);
    expect(r.blocked()).toBe(SEEMS);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
  });

  it("isn't sent by Create PR where Featra opens no PR by itself", async () => {
    await begin({ yaml: "openFeaturePrs: false\n" });
    await movedOut(side);
    await approve();
    const refused = await goOn();
    r.stillOpen();
    expect(refused).toEqual([SEEMS, SEEMS]);
    expect(await r.prs()).toEqual([]);
  });
});

it("stays open when main then changes a file that the feature had changed too, also after a restart", async () => {
  const log = "CHANGELOG.md";
  await writeFile(join(r.dir(), log), "old\n");
  w.repo.commit(r.dir(), "changelog");
  await begin({ yaml: "openFeaturePrs: false\n" });
  await w.commitOn(FEATURE_BRANCH, log, "feature\nold\n");
  await movedOut(() => r.commitOnGithub(log, "old\n"));
  expect(r.blocked()).toBe(SEEMS);
  await approve();
  r.commitOnGithub(log, "later\nold\n");
  const refused = await goOn();
  r.stillOpen();
  expect(refused).toEqual([SEEMS, SEEMS]);
  expect(await r.prs()).toEqual([]);
  expect(w.notices.map((n) => n.notice.outcome)).not.toContain("behind main");
  await w.restart();
  expect(r.blocked()).toBe(SEEMS);
  r.stillOpen();
});

it.each([false, true])(
  "stays open when main changed that file before it took the feature out (accepted: %s)",
  async (accepted) => {
    const log = "CHANGELOG.md";
    await writeFile(join(r.dir(), log), "old\n");
    w.repo.commit(r.dir(), "changelog");
    await begin({ yaml: "openFeaturePrs: false\n" });
    await w.commitOn(FEATURE_BRANCH, log, "feature\nold\n");
    if (accepted) await w.acceptOnBranch();
    await movedOut(() => {
      r.commitOnGithub(log, "own\nfeature\nold\n");
      r.commitOnGithub(log, "own\nold\n");
    });
    await w.poll();
    r.stillOpen();
    expect(r.blocked()).toBe(SEEMS);
  },
);

it("doesn't merge by itself after UAT", async () => {
  await begin({ yaml: "uat: true\n" });
  const ready = withScenarios(withUatStarted(w.onFeature(), at()), [SCENARIO], "session:chat-1", at());
  await onBranch(ready);
  await movedOut(side);
  await onBranch(withUatResult(w.onFeature(), 0, SCENARIO.title, "passed", at()) as Card);
  await w.poll();
  await goOn();
  r.stillOpen();
  expect(await w.callsOf("pr merge")).toEqual([]);
  expect(r.blocked()).toBe(SEEMS);
});

it("is Done once main has the feature's work again", async () => {
  await begin();
  await movedOut(side);
  await approve();
  r.commitOnGithub("feature.txt", "feature\n");
  r.commitOnGithub("more.txt", "one\ntwo\nthree\n");
  await goOn();
  expect(w.onMain().status).toBe("done");
  expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "more.txt"]);
});
