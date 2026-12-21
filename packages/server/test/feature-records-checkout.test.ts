/**
 * BUG-68: a feature's records land on its branch when that branch is checked out in another worktree, so removing
 * that worktree right after the write loses none of them. The Accept recorded after a failed merge runs in the feature
 * end tests' world (feature-end-world.ts); the changes asked, handled and dismissed and the Dev Lead's summary run in
 * the UAT tests' world (uat-world.ts) with UAT off. Both are a real repository, scanner, watches, card lane and
 * services; only the chat manager, the clock and the check command are faked.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { changesOf, evidenceState, FEATURE_END_MESSAGES, summaryOf } from "@featra/work-format";
import { createFeatureChanges } from "../src/feature-changes.ts";
import { createFeatureSummary } from "../src/feature-summary.ts";
import type { CardRepo } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

const now = () => new Date("2026-12-20T10:00:00Z");

/** `branch` checked out in a worktree of its own, as a developer's is. */
function checkedOut(repo: CardRepo, branch: string): string {
  const side = join(repo.root, "side");
  repo.git(repo.main, "worktree", "add", "-q", side, branch);
  return side;
}

/** The worktree is left with nothing uncommitted, then removed, as its owner may do at once. */
function removed(repo: CardRepo, side: string): void {
  expect(repo.git(side, "status", "--porcelain")).toBe("");
  repo.git(repo.main, "worktree", "remove", "--force", side);
}

describe("the user's Accept after a failed merge, with the feature's branch checked out elsewhere", () => {
  const w = featureWorld();

  it("is on the branch once that checkout is removed", async () => {
    await w.start({ remote: false });
    const side = checkedOut(w.repo, FEATURE_BRANCH);
    await w.settle();
    // Main moves on as Approve enters the lane: the merge is refused, and the Accept is recorded after it.
    w.beforeLane = async () => {
      await writeFile(join(w.repo.main, "other.txt"), "other\n");
      w.repo.commit(w.repo.main, "main: other.txt");
    };
    await expect(w.features.approve(w.repo.main, "FEAT-1")).rejects.toThrow(FEATURE_END_MESSAGES.moved("main"));
    removed(w.repo, side);
    await w.settle();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
  });
});

describe("changes and the summary, with the feature's branch checked out elsewhere", () => {
  let w: UatWorld;
  let side = "";
  const dir = () => w.repo.main;
  const changes = () => createFeatureChanges({ scan: w.watches.scan, now, lane: w.lane, chats: w.chats });

  beforeEach(async () => {
    w = await uatWorld();
    await w.start({ yaml: "" });
    w.others = LEAD_CHATS;
    side = checkedOut(w.repo, BRANCH);
    await w.settle();
  });

  afterEach(async () => {
    await w.dispose();
  });

  /** The checkout is removed after the write; what the branch has then. */
  async function afterRemoval() {
    removed(w.repo, side);
    await w.settle();
    return w.onBranch();
  }

  it("keeps the changes asked", async () => {
    expect(await changes().ask(dir(), "FEAT-1", "Rename Save to Keep.")).toEqual({ recorded: true });
    const feature = await afterRemoval();
    expect(changesOf(feature)?.asked.map((n) => n.text)).toEqual(["Rename Save to Keep."]);
  });

  it("keeps the Dev Lead's changes handled", async () => {
    await changes().ask(dir(), "FEAT-1", "Rename Save to Keep.");
    await changes().handled(dir(), { feature: "FEAT-1", reply: "Renamed it." }, LEAD);
    const feature = await afterRemoval();
    expect(changesOf(feature)?.reply?.text).toBe("Renamed it.");
  });

  it("keeps the user's Dismiss", async () => {
    await changes().ask(dir(), "FEAT-1", "Rename Save to Keep.");
    await changes().dismiss(dir(), "FEAT-1");
    const feature = await afterRemoval();
    expect(feature.history.at(-1)?.field).toBe("changes-dismissed");
    expect(changesOf(feature)).toBeNull();
  });

  it("keeps the Dev Lead's summary", async () => {
    const summary = createFeatureSummary({ scan: w.watches.scan, now, lane: w.lane, chats: w.chats });
    await summary.write(dir(), { feature: "FEAT-1", summary: "Sign in works." }, LEAD);
    const feature = await afterRemoval();
    expect(summaryOf(feature)?.text).toBe("Sign in works.");
  });
});
