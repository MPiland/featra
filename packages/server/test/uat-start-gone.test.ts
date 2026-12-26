/**
 * BUG-99 with BUG-66: a Tester's start whose card, or whose whole worktree, goes just as Featra records it. A real
 * repository, scanner, watches, card lane and UAT service (uat-world.ts); the disk is changed just before the first git
 * Featra runs once the card is written (git-moments.ts), as a story's cleanup would by chance.
 */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseCard, serializeCard, setStatus, uatStatusOf } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { atGit } from "./git-moments.ts";
import { BRANCH, uatWorld, type UatWorld } from "./uat-world.ts";

let w: UatWorld;
let side: string;

withoutInheritedGitConfig();

beforeEach(async () => {
  w = await uatWorld();
  await w.start({ story1: "In Progress" });
  side = join(w.repo.root, "side");
  w.repo.git(w.repo.main, "worktree", "add", "-q", side, BRANCH);
});

afterEach(async () => {
  await w.dispose();
});

const feature = () => join(side, cardPath("FEAT-1"));

/** STORY-1 done in the checkout, which starts FEAT-1's Tester, with `act` once the start's card is written there. */
async function startWith(act: () => void) {
  const at = atGit(feature(), "the first git after the write", act);
  w.gitRun = at.run;
  await w.restart();
  const story = parseCard(await w.repo.read(side, "STORY-1"));
  await w.repo.write(side, setStatus(story, "Done", "developer", "2026-12-01T11:00:00Z"));
  w.repo.git(side, "commit", "-q", "-m", "STORY-1 Done", "--", cardPath("STORY-1"));
  await w.settle();
  await w.settle();
  expect(at.fired).toBe(true);
}

it("starts the Tester on the branch when its worktree is removed, and says why the first try failed", async () => {
  await startWith(() => void w.repo.git(w.repo.main, "worktree", "remove", "--force", side));
  expect(existsSync(side)).toBe(false);
  expect(w.logs).toEqual([
    `UAT can't start the Tester on FEAT-1: Couldn't commit FEAT-1's card, so nothing was saved. ${side} is gone.`,
  ]);
  expect(uatStatusOf(w.onBranch())).toBe("writing");
  expect(w.started).toHaveLength(1);
  expect(w.uat.watchStalled(() => {}).stalled).toEqual([]);
});

it("keeps the card on the branch when only its file goes", async () => {
  const before = serializeCard(w.onBranch());
  const tip = () => w.repo.git(w.repo.main, "log", "-1", "--format=%s", BRANCH);
  await startWith(() => rmSync(feature()));
  expect(serializeCard(w.onBranch())).toBe(before);
  expect(tip()).toBe("STORY-1 Done");
  expect(w.logs).toEqual([expect.stringContaining(`${cardPath("FEAT-1")} was deleted meanwhile. Try again.`)]);
  expect(w.started).toEqual([]);
});
