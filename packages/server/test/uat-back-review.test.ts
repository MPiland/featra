/**
 * A failure goes back, review fixes (STORY-95): the run takes results only once its scenarios are ready, a send the
 * card didn't record is recorded rather than sent twice, failures the Dev Lead never put anywhere can be sent again,
 * feedback is routed after the feature merged, a bug filing that is tried again finds its bug, and a Fail's note is
 * capped. Same world as uat-back.test.ts: real repository, scanner, watches, card lane, UAT service and bug filing;
 * only the chat manager is faked (uat-world.ts).
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  draftAuthor,
  FEEDBACK_MAX,
  FEEDBACK_MESSAGES,
  feedbackOf,
  failureBug,
  parseCard,
  scenariosOf,
  serializeCard,
  setStatus,
  UAT_BACK_MESSAGES,
  uatStatusOf,
  type Scenario,
} from "@featra/work-format";
import { createBugFiling } from "../src/bug-filing.ts";
import { cardPath } from "./card-repo.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld();
  await w.start();
  w.others = LEAD_CHATS;
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE, TWO] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
});

const dir = () => w.repo.main;
const result = (scenario: number, r: "passed" | "failed", more: { note?: string; stop?: boolean } = {}) =>
  w.uat.result({ dir: dir(), id: "FEAT-1", scenario, title: [ONE, TWO][scenario]!.title, result: r, ...more });
const toLead = () => w.sent.filter((m) => m.id === LEAD).map((m) => m.text);
const send = () => w.uat.send(dir(), "FEAT-1");
const story1 = () => parseCard(w.repo.git(w.repo.main, "show", `${BRANCH}:${cardPath("STORY-1")}`) + "\n");
/** A lock on the feature's branch, as another git writing it leaves one: the card's writes onto it fail. */
const lockBranch = () => writeFile(join(w.repo.main, ".git", "refs", "heads", `${BRANCH}.lock`), "");
const unlockBranch = () => rm(join(w.repo.main, ".git", "refs", "heads", `${BRANCH}.lock`), { force: true });

describe("results are taken only when the run is ready (review MUST-FIX 2)", () => {
  it("refuses a result while the follow-up run's Tester is still picking the scenarios", async () => {
    await result(0, "failed", { note: "No home page" });
    await result(1, "passed");
    await w.uat.routeFailure(dir(), { feature: "FEAT-1", scenario: "Sign in", to: "story", story: "STORY-1" }, LEAD);
    const done = setStatus(story1(), "Done", "developer", "2026-12-01T11:00:00Z");
    await w.repo.commitOn(BRANCH, (tree) => writeFile(join(tree, cardPath("STORY-1")), serializeCard(done)), "fixed");
    await w.settle();
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    await expect(result(0, "passed")).rejects.toThrow(UAT_BACK_MESSAGES.notReady("FEAT-1"));
    expect(scenariosOf(w.onBranch())[0]?.result).toBe("failed");
  });
});

describe("a send the Dev Lead has but the card didn't record (review SHOULD-FIX 4)", () => {
  it("says not recorded, and the next send records it without sending the failures twice", async () => {
    await result(0, "failed", { note: "No home page" });
    await lockBranch();
    await expect(send()).resolves.toEqual({ recorded: false });
    await unlockBranch();
    expect(toLead()).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("ready");
    await expect(send()).resolves.toEqual({ recorded: true });
    expect(toLead()).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("sent");
  });

  it("keeps feedback's number, and records it with the next", async () => {
    await lockBranch();
    await expect(w.uat.feedback(dir(), "FEAT-1", "The button is small")).resolves.toEqual({ recorded: false });
    await unlockBranch();
    await expect(w.uat.feedback(dir(), "FEAT-1", "The font is light")).resolves.toEqual({ recorded: true });
    expect(toLead()[0]).toContain("(#1): The button is small");
    expect(toLead()[1]).toContain("(#2): The font is light");
    expect(feedbackOf(w.onBranch())).toEqual([{ text: "The button is small" }, { text: "The font is light" }]);
  });
});

describe("failures the Dev Lead never put anywhere (review SHOULD-FIX 5)", () => {
  it("can be sent again once its chat isn't working on them, and only those", async () => {
    await result(0, "failed", { note: "No home page" });
    await result(1, "failed", { note: "Still signed in" });
    expect(toLead()).toHaveLength(1);
    await expect(send()).rejects.toThrow(UAT_BACK_MESSAGES.sentAlready("FEAT-1"));
    await w.uat.routeFailure(dir(), { feature: "FEAT-1", scenario: "Sign in", to: "story", story: "STORY-1" }, LEAD);
    w.turnEnds(LEAD);
    await expect(send()).resolves.toEqual({ recorded: true });
    expect(toLead()).toHaveLength(2);
    expect(toLead()[1]).toContain('"Sign out" (from STORY-1): Still signed in');
    expect(toLead()[1]).not.toContain("No home page");
    w.turnEnds(LEAD);
    await w.uat.routeFailure(dir(), { feature: "FEAT-1", scenario: "Sign out", to: "story", story: "STORY-1" }, LEAD);
    await expect(send()).rejects.toThrow(UAT_BACK_MESSAGES.sentAlready("FEAT-1"));
    expect(toLead()).toHaveLength(2);
  });
});

describe("feedback routed after the feature merged (review SHOULD-FIX 6)", () => {
  it("is written where the base has the feature", async () => {
    await w.uat.feedback(dir(), "FEAT-1", "The button is small");
    w.repo.git(w.repo.main, "merge", "--no-ff", "-q", "-m", "Merge FEAT-1", BRANCH);
    await w.settle();
    const answer = await w.uat.routeFeedback(dir(), { feature: "FEAT-1", feedback: 1, to: "roadmap" }, LEAD);
    expect(answer.message).toBe(FEEDBACK_MESSAGES.routed(1, "roadmap"));
    const onMain = parseCard(await readFile(join(w.repo.main, cardPath("FEAT-1")), "utf8"));
    expect(feedbackOf(onMain)).toEqual([{ text: "The button is small", to: "roadmap" }]);
  });
});

describe("a bug filing tried again (review nit)", () => {
  it("finds the bug a route filed before it failed to record it, and files no second one", async () => {
    await result(0, "failed", { note: "No home page", stop: true });
    const failure = scenariosOf(w.onBranch())[0]!;
    const bugs = createBugFiling({ scan: w.watches.scan, now: () => new Date("2026-12-01T10:00:00Z"), lane: w.lane });
    const filed = await bugs.file(
      dir(),
      failureBug(failure, "Home page is blank"),
      "feature:FEAT-1",
      draftAuthor(LEAD),
    );
    await w.settle();
    await w.uat.routeFailure(
      dir(),
      { feature: "FEAT-1", scenario: "Sign in", to: "bug", title: "Home page is blank" },
      LEAD,
    );
    expect(scenariosOf(w.onBranch())[0]?.sentTo).toBe(filed.id);
    const files = w.repo.git(w.repo.main, "ls-tree", "--name-only", BRANCH, ".featra/cards/").split("\n");
    expect(files.filter((f) => /\/BUG-\d+-/.test(f))).toHaveLength(1);
  });
});

describe("a Fail's note is capped (review nit)", () => {
  it("refuses a note over the limit, saving nothing", async () => {
    await expect(result(0, "failed", { note: "x".repeat(FEEDBACK_MAX + 1) })).rejects.toThrow(
      FEEDBACK_MESSAGES.tooLong,
    );
    expect(scenariosOf(w.onBranch())[0]?.result).toBeUndefined();
  });
});
