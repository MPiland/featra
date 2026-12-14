/**
 * A failure goes back, on the server (STORY-95): a real repository with FEAT-1 at UAT on its branch, the real scanner,
 * watches, card lane, UAT service and bug filing, and work-format's rules (uat-world.ts). Only the chat manager is
 * faked: it records what each chat is sent, and lists the Testers started and the feature's Dev Lead, as the real one
 * does. The Dev Lead's and the Tester's tool calls are made as the agent bridge makes them.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHANGES_REFUSALS,
  evidenceState,
  FEEDBACK_MESSAGES,
  feedbackOf,
  inRun,
  notLeadOf,
  parseCard,
  scenariosOf,
  serializeCard,
  setStatus,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  uatStatusOf,
  type Scenario,
} from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

const ONE: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "Home shows",
  story: "STORY-1",
};
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };
const THREE: Scenario = { title: "Wrong password", steps: ["Sign in wrong"], expected: "It says so", story: "STORY-1" };

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld();
  await w.start();
  w.others = LEAD_CHATS;
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE, TWO, THREE] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
});

const dir = () => w.repo.main;
const result = (scenario: number, r: "passed" | "failed", more: { note?: string; stop?: boolean } = {}) =>
  w.uat.result({
    dir: dir(),
    id: "FEAT-1",
    scenario,
    title: scenariosOf(w.onBranch())[scenario]!.title,
    result: r,
    ...more,
  });
const story1 = () => parseCard(w.repo.git(w.repo.main, "show", `${BRANCH}:${cardPath("STORY-1")}`) + "\n");
const toLead = () => w.sent.filter((m) => m.id === LEAD).map((m) => m.text);
const route = (scenario: string, to: string, by = LEAD, title?: string) =>
  w.uat.routeFailure(
    dir(),
    to === "bug"
      ? { feature: "FEAT-1", scenario, to: "bug", title: title ?? scenario }
      : { feature: "FEAT-1", scenario, to: "story", story: to },
    by,
  );
/** Fails Sign in with a note and passes the rest: the run is over, and its failure goes to the Dev Lead. */
async function failOne() {
  await result(0, "failed", { note: "The home page never shows" });
  await result(1, "passed");
  await result(2, "passed");
  await w.settle();
}
/** STORY-1 done again, as its fix being accepted leaves it. */
const doneAgain = () => serializeCard(setStatus(story1(), "Done", "developer", "2026-12-01T11:00:00Z"));
/** STORY-1 done again on the feature's branch. */
async function fixed() {
  const done = doneAgain();
  await w.repo.commitOn(BRANCH, (tree) => writeFile(join(tree, cardPath("STORY-1")), done), "fixed");
  await w.settle();
}
/** STORY-1 done again by a commit in a new checkout of the feature's branch, as a developer's session makes one. */
async function fixedInCheckout(): Promise<string> {
  const side = join(w.repo.root, "side");
  w.repo.git(dir(), "worktree", "add", "-q", side, BRANCH);
  await writeFile(join(side, cardPath("STORY-1")), doneAgain());
  w.repo.git(side, "commit", "-q", "-am", "fixed");
  await w.settle();
  return side;
}
/** The fix committed in a checkout that refuses the commit recording the Tester's start, as one being removed would. */
async function refusedInCheckout(): Promise<string> {
  await failOne();
  await route("Sign in", "STORY-1");
  await w.settle();
  const hooks = join(w.repo.root, "hooks");
  await mkdir(hooks);
  await writeFile(join(hooks, "commit-msg"), '#!/bin/sh\ngrep -q "being written" "$1" && exit 1\nexit 0\n', {
    mode: 0o755,
  });
  w.repo.git(dir(), "config", "core.hooksPath", hooks);
  const side = await fixedInCheckout();
  expect(w.started).toHaveLength(1);
  expect(uatStatusOf(w.onBranch())).toBe("sent");
  return side;
}

describe("AC1: a failed scenario keeps its note", () => {
  it("saves the note with the Fail on the feature's branch", async () => {
    await result(0, "failed", { note: "The home page never shows" });
    expect(scenariosOf(w.onBranch())[0]).toEqual({ ...ONE, result: "failed", note: "The home page never shows" });
    expect(toLead()).toEqual([]);
  });
});

describe("AC2: the failures go to the Dev Lead at once", () => {
  it("sends every failure in one message when the run is over, and the run takes no more results", async () => {
    await result(0, "failed", { note: "The home page never shows" });
    await result(1, "failed", { note: "Still signed in" });
    expect(toLead()).toEqual([]);
    await result(2, "passed");
    expect(toLead()).toHaveLength(1);
    expect(toLead()[0]).toContain('"Sign in" (from STORY-1): The home page never shows');
    expect(toLead()[0]).toContain('"Sign out" (from STORY-1): Still signed in');
    expect(toLead()[0]).toContain("finished the run");
    expect(uatStatusOf(w.onBranch())).toBe("sent");
    await expect(result(2, "failed")).rejects.toThrow(UAT_BACK_MESSAGES.sentAlready("FEAT-1"));
  });

  it("sends the failures so far and ends the run there on Send now and stop", async () => {
    await result(0, "failed", { note: "The home page never shows", stop: true });
    expect(toLead()).toHaveLength(1);
    expect(toLead()[0]).toContain("stopped the run at a failure");
    expect(scenariosOf(w.onBranch()).map((s) => s.result)).toEqual(["failed", undefined, undefined]);
    expect(uatStatusOf(w.onBranch())).toBe("sent");
    await expect(result(1, "passed", { stop: true })).rejects.toThrow(UAT_BACK_MESSAGES.stopOnFail);
  });

  it("keeps the result when the Dev Lead's chat refuses the failures, and the run's send goes later", async () => {
    w.sendFails = "The chat is busy.";
    await result(0, "failed", { note: "x" });
    await result(1, "passed");
    await expect(result(2, "passed")).resolves.toEqual({ unsent: "The chat is busy." });
    expect(scenariosOf(w.onBranch()).map((s) => s.result)).toEqual(["failed", "passed", "passed"]);
    expect(uatStatusOf(w.onBranch())).toBe("ready");
    w.sendFails = null;
    await w.uat.send(dir(), "FEAT-1");
    expect(toLead()).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("sent");
    await expect(w.uat.send(dir(), "FEAT-1")).rejects.toThrow(UAT_BACK_MESSAGES.sentAlready("FEAT-1"));
  });

  it("says so, sending nothing, when the feature has no Dev Lead chat", async () => {
    w.others = [];
    await result(0, "failed", { note: "x", stop: false });
    await result(1, "passed");
    await expect(result(2, "passed")).resolves.toEqual({ unsent: CHANGES_REFUSALS.noLead });
    expect(uatStatusOf(w.onBranch())).toBe("ready");
  });
});

describe("AC3: the Dev Lead reopens the story each failure belongs to, or files a bug", () => {
  it("reopens the story with the note, and the run says where the failure went", async () => {
    await failOne();
    const answer = await route("Sign in", "STORY-1");
    expect(answer.message).toContain('"Sign in" went to STORY-1');
    const story = story1();
    expect(story.status).toBe("New");
    expect(story.tasks.at(-1)?.text).toBe('Fix UAT failure "Sign in": The home page never shows');
    expect(story.history).toContainEqual(expect.objectContaining({ field: "reopened", by: `session:${LEAD}` }));
    expect(scenariosOf(w.onBranch())[0]).toMatchObject({ sentTo: "STORY-1", note: "The home page never shows" });
    await expect(route("Sign in", "STORY-1")).rejects.toThrow(UAT_BACK_MESSAGES.routedAlready("Sign in", "STORY-1"));
  });

  it("refuses any chat but the feature's Dev Lead, and a story that isn't the feature's, changing nothing", async () => {
    await failOne();
    await expect(route("Sign in", "STORY-1", "dev-1")).rejects.toThrow(notLeadOf("FEAT-1"));
    await expect(route("Sign in", "STORY-2")).rejects.toThrow(UAT_BACK_MESSAGES.cancelled("STORY-2"));
    await expect(route("Sign in", "STORY-9")).rejects.toThrow(UAT_MESSAGES.notStory("STORY-9", "FEAT-1"));
    expect(story1().status).toBe("Done");
    expect(scenariosOf(w.onBranch())[0]?.sentTo).toBeUndefined();
  });

  it("refuses before the failures went", async () => {
    await result(0, "failed", { note: "x" });
    await expect(route("Sign in", "STORY-1")).rejects.toThrow(UAT_BACK_MESSAGES.notSent("FEAT-1"));
  });

  it("files a failure that fits no story as a bug under the feature", async () => {
    await failOne();
    const answer = await route("Sign in", "bug", LEAD, "Home page is blank");
    const bug = scenariosOf(w.onBranch())[0]?.sentTo ?? "";
    expect(bug).toMatch(/^BUG-\d+$/);
    expect(answer.message).toContain(`went to ${bug}`);
    const files = w.repo.git(w.repo.main, "ls-tree", "--name-only", BRANCH, ".featra/cards/").split("\n");
    const file = files.find((f) => f.includes(`/${bug}-`)) ?? "";
    const card = parseCard(w.repo.git(w.repo.main, "show", `${BRANCH}:${file}`) + "\n");
    expect(card).toMatchObject({ type: "bug", parent: "FEAT-1", title: "Home page is blank" });
    expect(card.description).toContain("The home page never shows");
  });
});

describe("AC4: the follow-up run", () => {
  it("starts a Tester once the fix is done, which picks the failed and affected scenarios; passed ones keep theirs", async () => {
    await failOne();
    await route("Sign in", "STORY-1");
    await w.settle();
    expect(w.started).toHaveLength(1);
    await fixed();
    expect(w.started).toHaveLength(2);
    const tester = w.started[1]!.id;
    const brief = w.sent.find((m) => m.id === tester)?.text ?? "";
    expect(brief).toContain("Mark the UAT scenarios affected by the fixes for FEAT-1");
    expect(brief).toContain("(fixed in STORY-1)");
    await expect(w.uat.markAffected(dir(), { feature: "FEAT-1", scenarios: ["Sign out"] }, LEAD)).rejects.toThrow(
      UAT_MESSAGES.notTester,
    );
    await expect(w.uat.save(dir(), { feature: "FEAT-1", scenarios: [ONE] }, tester)).rejects.toThrow(
      UAT_BACK_MESSAGES.noResave("FEAT-1"),
    );
    const answer = await w.uat.markAffected(dir(), { feature: "FEAT-1", scenarios: ["Sign out"] }, tester);
    expect(answer.message).toBe(UAT_BACK_MESSAGES.followUp("FEAT-1", 2));
    const scenarios = scenariosOf(w.onBranch());
    expect(inRun(scenarios).map((r) => r.scenario.title)).toEqual(["Sign in", "Sign out"]);
    expect(scenarios[2]).toEqual({ ...THREE, result: "passed" });
    expect(uatStatusOf(w.onBranch())).toBe("ready");
    await result(0, "passed");
    await result(1, "passed");
    expect(evidenceState(w.onBranch()).accepted).toBe(true);
  });
});

describe("BUG-66: a fix committed from a checkout of the feature's branch that goes right after", () => {
  withoutInheritedGitConfig();
  it("keeps the follow-up's Tester on the branch once that checkout is removed, and the Tester picks the run", async () => {
    await failOne();
    await route("Sign in", "STORY-1");
    await w.settle();
    const side = await fixedInCheckout();
    expect(w.started).toHaveLength(2);
    // The Tester's start is on the branch, not an edit left in a checkout its owner may remove at once.
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(w.repo.git(side, "status", "--porcelain")).toBe("");
    w.repo.git(dir(), "worktree", "remove", "--force", side);
    await w.settle();
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(w.started).toHaveLength(2);
    const answer = await w.uat.markAffected(dir(), { feature: "FEAT-1", scenarios: ["Sign out"] }, w.started[1]!.id);
    expect(answer.message).toBe(UAT_BACK_MESSAGES.followUp("FEAT-1", 2));
  });

  it("starts the Tester once that checkout leaves the branch, when its start couldn't be committed there", async () => {
    const side = await refusedInCheckout();
    w.repo.git(side, "switch", "-q", "--detach");
    await w.settle();
    expect(w.started).toHaveLength(2);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(w.uat.watchStalled(() => {}).stalled).toEqual([]);
  });

  it("starts the Tester once that checkout is gone, when its start couldn't be committed there", async () => {
    const side = await refusedInCheckout();
    w.repo.git(dir(), "worktree", "remove", "--force", side);
    await w.settle();
    expect(w.started).toHaveLength(2);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });
});

describe("AC5: feedback that isn't a failure", () => {
  it("goes to the Dev Lead and stays on the card, and the Dev Lead says where it went", async () => {
    await w.uat.feedback(dir(), "FEAT-1", "The button is small");
    expect(toLead()[0]).toContain("UAT feedback on FEAT-1 (#1): The button is small");
    expect(feedbackOf(w.onBranch())).toEqual([{ text: "The button is small" }]);
    await expect(w.uat.routeFeedback(dir(), { feature: "FEAT-1", feedback: 1, to: "STORY-1" }, LEAD)).rejects.toThrow(
      FEEDBACK_MESSAGES.notDraft("STORY-1"),
    );
    await expect(
      w.uat.routeFeedback(dir(), { feature: "FEAT-1", feedback: 1, to: "roadmap" }, "dev-1"),
    ).rejects.toThrow(notLeadOf("FEAT-1"));
    const answer = await w.uat.routeFeedback(dir(), { feature: "FEAT-1", feedback: 1, to: "roadmap" }, LEAD);
    expect(answer.message).toBe(FEEDBACK_MESSAGES.routed(1, "roadmap"));
    expect(feedbackOf(w.onBranch())).toEqual([{ text: "The button is small", to: "roadmap" }]);
  });

  it("doesn't hold the feature back: the run goes on and passing it accepts the feature", async () => {
    await w.uat.feedback(dir(), "FEAT-1", "The button is small");
    await expect(w.uat.feedback(dir(), "FEAT-1", " ")).rejects.toThrow(FEEDBACK_MESSAGES.empty);
    await result(0, "passed");
    await result(1, "passed");
    await result(2, "passed");
    expect(evidenceState(w.onBranch()).accepted).toBe(true);
  });
});
