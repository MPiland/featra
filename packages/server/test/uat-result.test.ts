/**
 * The UAT run on the server (STORY-94): a real repository with FEAT-1 at UAT on its branch, the real scanner, watches,
 * card lane and UAT service, and work-format's rules (uat-world.ts). Each Pass or Fail is written to the card on the
 * feature's branch; the one that makes every scenario passed records the user's Accept. Only the chat manager is faked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evidenceState, scenariosOf, UAT_MESSAGES, type ReadyItem, type Scenario } from "@featra/work-format";
import { uatWorld, type UatWorld } from "./uat-world.ts";

const ONE: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "Home shows",
  story: "STORY-1",
};
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld();
  await w.start();
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE, TWO] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
});

const result = (scenario: number, title: string, r: "passed" | "failed") =>
  w.uat.result({ dir: w.repo.main, id: "FEAT-1", scenario, title, result: r });

describe("STORY-94 AC2: each Pass or Fail is saved on the feature's card", () => {
  it("writes the result to the card on the feature's branch, where a restart reads it", async () => {
    await result(0, "Sign in", "passed");
    await result(1, "Sign out", "failed");
    await w.restart();
    expect(scenariosOf(w.onBranch())).toEqual([
      { ...ONE, result: "passed" },
      { ...TWO, result: "failed" },
    ]);
    expect(evidenceState(w.onBranch()).accepted).toBe(false);
  });

  it("refuses a result once the scenarios changed, writing nothing", async () => {
    await expect(result(0, "Sign out", "passed")).rejects.toThrow(UAT_MESSAGES.changed);
    expect(scenariosOf(w.onBranch()).map((s) => s.result)).toEqual([undefined, undefined]);
  });
});

describe("STORY-94 AC4: passing every scenario accepts the feature", () => {
  it("records the user's Accept with the last Pass, and the Inbox no longer says it is ready to test", async () => {
    const heard: ReadyItem[][] = [];
    const watching = w.uat.watch((items) => heard.push(items));
    expect(watching.ready.map((r) => r.feature)).toEqual(["FEAT-1"]);
    await result(0, "Sign in", "passed");
    await result(1, "Sign out", "passed");
    await w.settle();
    const card = w.onBranch();
    expect(evidenceState(card).accepted).toBe(true);
    expect(card.history.at(-1)).toMatchObject({ by: "user" });
    expect(heard.at(-1)).toEqual([]);
    watching.stop();
  });

  it("then refuses more results, and a Tester's save, since the feature no longer waits at UAT", async () => {
    await result(0, "Sign in", "passed");
    await result(1, "Sign out", "passed");
    await expect(result(1, "Sign out", "failed")).rejects.toThrow(UAT_MESSAGES.notWaiting("FEAT-1"));
    await expect(w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE] }, "chat-1")).rejects.toThrow(
      UAT_MESSAGES.notWaiting("FEAT-1"),
    );
    expect(scenariosOf(w.onBranch()).map((s) => s.result)).toEqual(["passed", "passed"]);
  });
});
