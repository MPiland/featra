/**
 * Auto-merge of a story whose folder has something git hasn't finished (BUG-98): it waits, tells the Dev Lead why once,
 * and merges on its own once that is finished or cancelled. The real auto-merge, merge, scanner and watches, and real
 * git; the chat manager and the clock are faked.
 */
import { describe, expect, it } from "vitest";
import { errorMessage, isMerged, MERGE_MESSAGES, notMergedOf, parseCard } from "@featra/work-format";
import type { AutoMerge } from "../src/auto-merge.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";
import { beginMerge, SEARCHING, stops, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

/** What the Dev Lead is told of a story that waits. */
const told = (why: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: `${FEATURE_BRANCH}, on its own. ${why}` },
});

describe("a story that merges on its own while its folder isn't finished", () => {
  const { m, w, autoMerge, provenAt, proven, onFeature, settled, stopAll } = autoMergeWorld();
  const reasons = () => m.notices.map((n) => n.notice.outcome);

  async function stopped() {
    await m.start({ remote: false });
    await proven();
    beginMerge(m);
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
    beginMerge(m);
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
    // A scan sees that it was cancelled once the repository's watch has heard it.
    await until(async () => (await settled(auto), isMerged(onFeature())));
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  /** Auto-merge with STORY-1 proven, its session still at work, so it isn't tried yet. */
  async function working(merge?: typeof m.merges.merge) {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge(merge);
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
      beginMerge(m);
      w.clock.advance(120_000);
      await settled(auto);
    }
    expect(m.notices).toEqual([told(UNFINISHED), told(SEARCHING)]);
    stopAll();
  });
  it("tells the Dev Lead again when the story was moved back to work and is ready again at the same commit", async () => {
    const auto = await stopped();
    await w.moveOn("In Progress");
    await settled(auto);
    await w.moveOn("In Review");
    w.clock.advance(120_000);
    await settled(auto);
    expect(m.notices).toEqual([told(UNFINISHED), told(UNFINISHED)]);
    stopAll();
  });

  it("neither tries the story nor forgets what it told while git has the card's changes aside (BUG-100)", async () => {
    const auto = await stopped();
    const ready = await w.read();
    const committed = parseCard(w.repo.show(w.repo.main, STORY_BRANCH, "STORY-1"));
    const put = async (card: typeof ready) => {
      await w.repo.write(w.tree, card);
      await settled(auto);
    };
    await put(committed);
    await put(ready);
    w.clock.advance(120_000);
    await settled(auto);
    expect(m.notices).toEqual([told(UNFINISHED)]);

    await put(committed);
    w.repo.git(w.tree, "merge", "--abort");
    auto.recheck();
    await settled(auto);
    expect(m.logs).toHaveLength(1);
    expect(m.notices).toHaveLength(1);
    await put(ready);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("says nothing of a rebase cancelled as its merge begins, and merges once the session is idle (BUG-100)", async () => {
    let cancelled = false;
    const auto = await working(async (dir, id) => {
      if (!cancelled) {
        cancelled = true;
        w.repo.git(w.tree, "rebase", "--abort");
        m.running = true;
      }
      return m.merges.merge(dir, id);
    });
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    await settled(auto);
    await idle(auto);
    await until(() => cancelled);
    await settled(auto);
    expect(m.logs).toEqual([]);
    expect(m.notices).toEqual([]);
    // Its folder is on its branch again, as the merge will find it.
    await until(async () =>
      (await w.watches.scan(w.repo.main))!.resolution.cards.some((c) => c.owner.kind === "worktree"),
    );
    await idle(auto);
    await until(() => m.notices.length > 0);
    expect(reasons()).toEqual(["merged"]);
    stopAll();
  });

  it.each([
    ["not proven", "In Review", MERGE_MESSAGES.notOnItsOwn("STORY-1")],
    ["not in review", "In Progress", MERGE_MESSAGES.notReady("STORY-1", "In Progress")],
  ])("tries again by itself when its merge began while its card still read as %s (BUG-123)", async (_, status, why) => {
    const refused: string[] = [];
    await m.start({ remote: false });
    await m.verified(status);
    w.repo.commit(w.tree, "what git has while a rebase holds the changes to the card");
    await w.moveOn("In Review");
    await provenAt(w.tree, "STORY-1", m.tip(STORY_BRANCH));
    const auto = autoMerge(async (dir, id) => {
      if (refused.length > 0) return m.merges.merge(dir, id, { auto: true });
      const ready = await w.read();
      await w.repo.write(w.tree, parseCard(w.repo.show(w.repo.main, STORY_BRANCH, "STORY-1")));
      try {
        return await m.merges.merge(dir, id, { auto: true });
      } catch (err) {
        refused.push(errorMessage(err));
        throw err;
      } finally {
        // Seen while this try still runs, so no change to the card is left to start the next one.
        await w.repo.write(w.tree, ready);
        await w.settle();
      }
    });
    await until(() => refused.length > 0);
    await settled(auto);
    // The first wait after a refusal that may pass.
    w.clock.advance(15_000);
    await settled(auto);
    expect(refused).toEqual([why]);
    expect(isMerged(onFeature())).toBe(true);
    expect(notMergedOf(onFeature())).toBeNull();
    expect(reasons()).toEqual(["merged"]);
    stopAll();
  });
});
