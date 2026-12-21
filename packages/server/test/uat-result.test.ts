/**
 * The UAT run on the server (STORY-94): a real repository with FEAT-1 at UAT on its branch, the real scanner, watches,
 * card lane and UAT service, and work-format's rules (uat-world.ts). Each Pass or Fail is written to the card on the
 * feature's branch; the one that makes every scenario passed records the user's Accept. Only the chat manager is faked.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  scenariosOf,
  UAT_MESSAGES,
  type ReadyItem,
  type Scenario,
} from "@featra/work-format";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { BRANCH, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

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
  // A run that ends with a failure sends it to the feature's Dev Lead (STORY-95).
  w.others = LEAD_CHATS;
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

/** FEAT-1's branch checked out in a worktree of the project, and the scan that finds its card there. */
async function checkedOut(): Promise<string> {
  const tree = join(w.repo.root, "feature");
  w.repo.git(w.repo.main, "worktree", "add", "-q", tree, BRANCH);
  await w.settle();
  return tree;
}

describe("STORY-94 review: with the feature's branch checked out, each result is committed there", () => {
  // The repository's own hook must run, also under the pre-commit hook's `-c core.hooksPath`.
  withoutInheritedGitConfig();

  it("leaves nothing uncommitted in the way of switching to the base after the merge", async () => {
    const tree = await checkedOut();
    await result(0, "Sign in", "passed");
    await result(1, "Sign out", "passed");
    expect(w.repo.git(tree, "status", "--porcelain")).toBe("");
    const card = w.onBranch();
    expect(scenariosOf(card).map((s) => s.result)).toEqual(["passed", "passed"]);
    expect(evidenceState(card).accepted).toBe(true);
  });

  it("puts the card back, and says why, when git refuses the commit", async () => {
    const tree = await checkedOut();
    const hooks = join(w.repo.root, "hooks");
    await mkdir(hooks);
    await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\necho 'hook says no' >&2\nexit 1\n", { mode: 0o755 });
    w.repo.git(w.repo.main, "config", "core.hooksPath", hooks);
    const before = await w.repo.read(tree, "FEAT-1");
    await expect(result(0, "Sign in", "passed")).rejects.toThrow(
      FEATURE_END_MESSAGES.notCommitted("FEAT-1", "hook says no"),
    );
    expect(await w.repo.read(tree, "FEAT-1")).toBe(before);
    expect(w.repo.git(tree, "status", "--porcelain")).toBe("");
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
