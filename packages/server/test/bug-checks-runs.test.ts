/**
 * STORY-100 review: how often a bug's checks run. A new own commit of a Verified bug, whose withdrawal is itself a
 * commit of its card, runs the checks once, not again for that commit of cards; two bugs moved to Acceptance together
 * run once each, though each one's recorded evidence moves the branch under the other; and a story merged into the
 * feature is a new own commit, so a Verified bug is checked again there. A run whose own commit moved while it ran
 * records nothing, and the new one is checked; a card gone from a branch that is still there is not in review, but a
 * deleted branch is gone. Real services, sockets, git, cards and rules;
 * only the Agent SDK and the clock are faked, and the check command is a small Node script of the project.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { checkedEvent, evidenceState } from "@featra/work-format";
import { BUG_NOTES } from "../src/bug-checks.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let b: BugBranch;
let runs: () => Promise<number>;
let counter: ReturnType<typeof checkCounter>;
const rerun = (id: string) => w.window.ask("story.rerunChecks", { dir: w.dir, id });
/** Takes bugs out of review, by a commit of their cards alone, so later tests run only their own. */
const park = (...ids: string[]) =>
  b.commit(
    "Park",
    {},
    ids.map((id) => ({ id, status: "In Progress" })),
  );
const verifiedAt = (id: string, commit: string) => {
  const ev = evidenceState(b.onBranch(id));
  return ev.verified && ev.checkedHead === commit;
};

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "checksWhere: local\ncheckCommand: node check.cjs\n" });
  b = bugBranch(w);
  counter = checkCounter(w);
  runs = counter.runs;
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  await b.commit("Add the check", { "check.cjs": counter.check(), "fixed.txt": "fixed\n" });
});
afterAll(() => w.close());

describe("a bug's checks", () => {
  it("run once for a Verified bug's new own commit, and once more on Run checks", async () => {
    const bug = await b.fileBug("Lost focus");
    const own = await b.commit(`${bug}: Acceptance`, { "focus.txt": "1\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => verifiedAt(bug, own));
    // Settled: nothing more runs for it.
    expect(await rerun(bug)).toMatchObject({ ok: true });
    const before = await runs();

    const next = await b.commit("Tidy focus", { "focus.txt": "2\n" });
    await b.read();
    await w.until(() => verifiedAt(bug, next));
    expect(await rerun(bug)).toMatchObject({ ok: true });
    expect(await runs()).toBe(before + 2);
    await park(bug);
  });

  it("run once for each of two bugs moved to Acceptance together", async () => {
    const one = await b.fileBug("Lost scroll");
    const two = await b.fileBug("Lost sort");
    const own = await b.commit("Fix scroll and sort", { "both.txt": "1\n" }, [
      { id: one, status: "Acceptance" },
      { id: two, status: "Acceptance" },
    ]);
    const before = await runs();
    await b.read();
    await w.until(() => verifiedAt(one, own) && verifiedAt(two, own));
    expect(await rerun(one)).toMatchObject({ ok: true });
    expect(await rerun(two)).toMatchObject({ ok: true });
    expect(await runs()).toBe(before + 4);
    await park(one, two);
  });

  it("run again when a story merges into the feature, at the merge", async () => {
    const bug = await b.fileBug("Lost draft");
    const own = await b.commit(`${bug}: Acceptance`, { "draft.txt": "1\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => verifiedAt(bug, own));

    // A story's branch, with work of its own, merged into the feature as Merge does it.
    b.git("branch", "story/9-merge", b.feature);
    await w.repo.commitOn("story/9-merge", (tree) => writeFile(join(tree, "story.txt"), "work\n"), "Story work");
    const tree = b.git("merge-tree", "--write-tree", b.feature, "story/9-merge").split("\n")[0]!;
    const merge = b.git("commit-tree", tree, "-p", b.feature, "-p", "story/9-merge", "-m", "Merge STORY-9");
    b.git("update-ref", `refs/heads/${b.feature}`, merge);
    await b.read();
    await w.until(() => verifiedAt(bug, merge));
    expect(evidenceState(b.onBranch(bug)).checkedHead).toBe(merge);
    await park(bug);
  });

  it("record nothing for a run whose own commit moved while it ran, and check the new one", async () => {
    const bug = await b.fileBug("Lost caret");
    // Only this bug's checks run, held: another bug left in review would run held too, and the two would fill every
    // check slot (BUG-74). However the test ends, the held runs end with it.
    expect(await b.inReview()).toEqual([]);
    onTestFinished(() => counter.release());
    const before = await runs();
    const own = await b.commit(`${bug}: Acceptance`, { "check.cjs": counter.check(true), "caret.txt": "1\n" }, [
      { id: bug, status: "Acceptance" },
    ]);
    await b.read();
    // The run has started, and waits.
    await w.until(async () => (await runs()) === before + 1);
    const next = await b.commit("Tidy caret", { "caret.txt": "2\n" });
    await counter.release();
    await b.read();
    await w.until(() => verifiedAt(bug, next));
    expect(b.onBranch(bug).history.some((e) => e.field === "evidence" && e.to === checkedEvent(own))).toBe(false);
    await park(bug);
  });

  it("say on Run checks that a bug whose card left its branch isn't in review", async () => {
    const bug = await b.fileBug("Lost hover");
    const own = await b.commit(`${bug}: Acceptance`, { "hover.txt": "1\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => verifiedAt(bug, own));
    const file = b.fileOf(bug);
    await w.repo.commitOn(b.feature, (tree) => rm(join(tree, file)), `${bug}: remove`);
    await b.read();
    // A Run checks while the read's own check of it is in flight joins that one: the next is refused on its own.
    await w.until(async () => (await rerun(bug)).ok === false);
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.gone });
  });

  it("say on Run checks that a bug's branch is gone, once it is deleted", async () => {
    const without = b.git("rev-parse", b.feature);
    const bug = await b.fileBug("Lost tab");
    const own = await b.commit(`${bug}: Acceptance`, { "tab.txt": "1\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => verifiedAt(bug, own));
    // Settled: nothing runs for it now.
    expect(await rerun(bug)).toMatchObject({ ok: true });

    b.git("update-ref", "-d", `refs/heads/${b.feature}`);
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.branchGone });
    // Asked again, the branch is still gone (BUG-69).
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.branchGone });

    // The branch made again, from before the bug was filed: the bug isn't in review there.
    b.git("update-ref", `refs/heads/${b.feature}`, without);
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.gone });
  });
});
