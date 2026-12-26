/**
 * Auto-merge of a story whose folder has something git hasn't finished (BUG-98): it waits, tells the Dev Lead why once,
 * and merges on its own once that is finished or cancelled. The real auto-merge, merge, scanner and watches, and real
 * git; the chat manager and the clock are faked.
 */
import { describe, expect, it } from "vitest";
import { isMerged, notMergedOf } from "@featra/work-format";
import type { AutoMerge } from "../src/auto-merge.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";
import { SEARCHING, stops, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

/** What the Dev Lead is told of a story that waits. */
const told = (why: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: `${FEATURE_BRANCH}, on its own. ${why}` },
});

describe("a story that merges on its own while its folder isn't finished", () => {
  const { m, w, autoMerge, provenAt, proven, onFeature, settled, stopAll } = autoMergeWorld();
  const reasons = () => m.notices.map((n) => n.notice.outcome);

  /** A merge begun in the story's folder that changes no file; its card's changes stay in the folder. */
  function beginMerge() {
    const side = w.repo.git(w.tree, "commit-tree", "-p", "HEAD~1", "-m", "side", "HEAD^{tree}").trim();
    w.repo.git(w.tree, "merge", "-q", "--no-commit", "-s", "ours", side);
  }
  async function stopped() {
    await m.start({ remote: false });
    await proven();
    beginMerge();
    const auto = autoMerge();
    await settled(auto);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    expect(m.notices).toEqual([told(UNFINISHED)]);
    return auto;
  }

  it("waits, says why once, and merges without a click after the merge is cancelled", async () => {
    const auto = await stopped();
    for (let i = 0; i < 3; i++) {
      w.clock.advance(120_000);
      await settled(auto);
    }
    // A wait, not the story's own refusal, which would stand until another commit.
    // Corrected in the review of BUG-98: this expected no notice, so a story that stopped on a conflicted merge told nobody.
    expect(m.notices).toEqual([told(UNFINISHED)]);
    expect(notMergedOf(await w.read())).toBeNull();
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    w.repo.git(w.tree, "merge", "--abort");
    w.clock.advance(120_000);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(reasons()).toEqual(["not merged", "merged"]);
    stopAll();
  });

  it("tells the Dev Lead again when it waits for something else", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "merge", "--abort");
    // Names no commit yet, so the folder stays on its branch.
    w.repo.git(w.tree, "bisect", "start");
    w.clock.advance(120_000);
    await settled(auto);
    expect(m.notices).toEqual([told(UNFINISHED), told(SEARCHING)]);
    stopAll();
  });

  it("tells the Dev Lead again when it stops at a later commit", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "commit", "-q", "-m", "merged side");
    beginMerge();
    await provenAt(w.tree, "STORY-1", m.tip(STORY_BRANCH));
    await settled(auto);
    w.clock.advance(120_000);
    await settled(auto);
    expect(m.notices).toEqual([told(UNFINISHED), told(UNFINISHED)]);
    expect(isMerged(onFeature())).toBe(false);
    stopAll();
  });

  it("merges as soon as a session that cancelled it is idle", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "merge", "--abort");
    m.chatsChanged();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after the merge is finished with a commit and checked", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "commit", "-q", "-m", "merged side");
    await provenAt(w.tree, "STORY-1", m.tip(STORY_BRANCH));
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after a restart when it was cancelled meanwhile", async () => {
    await stopped();
    stopAll();
    w.repo.git(w.tree, "merge", "--abort");
    const auto = autoMerge();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after a rebase that took its folder off the branch is cancelled", async () => {
    await m.start({ remote: false });
    await proven();
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    const auto = autoMerge();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    w.repo.git(w.tree, "rebase", "--abort");
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  /** Auto-merge with STORY-1 proven, its session still at work, so it isn't tried yet. */
  async function working() {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge();
    await settled(auto);
    return auto;
  }
  /** The session ends its turn. */
  async function idle(auto: AutoMerge) {
    m.running = false;
    m.chatsChanged();
    await settled(auto);
  }

  it("tells the Dev Lead once that a rebase that took its folder off the branch holds it up (BUG-100)", async () => {
    const auto = await working();
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    await settled(auto);
    await idle(auto);
    // A scan sees the rebase once the repository's watch has heard it.
    await until(() => m.notices.length > 0);
    expect(m.notices).toEqual([told(UNFINISHED)]);
    for (let i = 0; i < 3; i++) {
      w.clock.advance(120_000);
      await settled(auto);
    }
    expect(m.notices).toEqual([told(UNFINISHED)]);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    expect(m.treeExists()).toBe(true);
    expect(isMerged(onFeature())).toBe(false);
    w.repo.git(w.tree, "rebase", "--abort");
    await until(() => m.notices.length > 1);
    expect(isMerged(onFeature())).toBe(true);
    expect(reasons()).toEqual(["not merged", "merged"]);
    stopAll();
  });

  it("tells the Dev Lead each reason once while they take turns at one commit (BUG-100)", async () => {
    const auto = await stopped();
    for (let i = 0; i < 2; i++) {
      w.repo.git(w.tree, "merge", "--abort");
      w.repo.git(w.tree, "bisect", "start");
      w.clock.advance(120_000);
      await settled(auto);
      w.repo.git(w.tree, "bisect", "reset");
      beginMerge();
      w.clock.advance(120_000);
      await settled(auto);
    }
    expect(m.notices).toEqual([told(UNFINISHED), told(SEARCHING)]);
    stopAll();
  });
});
