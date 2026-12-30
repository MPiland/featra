/**
 * A story's folder that is only partly back when auto-merge tries it (BUG-118): the refusal waits, and isn't the story's
 * own, which would stand until another commit. The real auto-merge, merge, scanner and watches, and real git; the chat
 * manager and the clock are faked.
 */
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES, MERGE_RETRYING, notMergedOf, STOP_MESSAGES } from "@featra/work-format";
import { ApiError } from "../src/api-error.ts";
import { FolderWait } from "../src/merge-route.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";
import { beginMerge, stops, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
/** The story's own committed file, and where it is while it isn't back. */
const file = () => join(w.tree, "src.txt");
const away = () => join(w.repo.root, "src.txt");
const told = (why: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: `${FEATURE_BRANCH}, on its own. ${why}` },
});
const LATER = 120_000;

/** Auto-merge after it tried STORY-1 while its folder had everything but `src.txt`. */
async function partlyBack(merge?: typeof m.merges.merge) {
  await m.start({ remote: false });
  await proven("In Review", "src.txt");
  await rename(file(), away());
  const auto = autoMerge(merge);
  await settled(auto);
  expect(isMerged(onFeature())).toBe(false);
  expect(m.notices).toEqual([told(MERGE_MESSAGES.incompleteAgent("STORY-1", ["src.txt"]))]);
  expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${MERGE_RETRYING.incomplete("STORY-1")}`]);
  expect(notMergedOf(await w.read())).toBeNull();
  return auto;
}

/** Auto-merge after so many tries that the files aren't just on their way. */
async function stillMissing(merge?: typeof m.merges.merge) {
  const auto = await partlyBack(merge);
  for (let i = 0; i < 4; i++) {
    w.clock.advance(LATER);
    await settled(auto);
  }
  return auto;
}
const missing = MERGE_MESSAGES.incomplete("STORY-1", ["src.txt"]);
const said = async () => (await w.read()).history.filter((e) => e.field === "not-merged").map((e) => e.to);

describe("a story whose folder is only partly back", () => {
  it("merges by itself once the folder is whole, and says why it waited once", async () => {
    const auto = await partlyBack();
    for (let i = 0; i < 3; i++) {
      w.clock.advance(LATER);
      await settled(auto);
    }
    expect(m.notices).toHaveLength(1);
    await rename(away(), file());
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    stopAll();
  });

  it("merges by itself also when its last file was only half written at the next try", async () => {
    const auto = await partlyBack();
    await writeFile(file(), "");
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    await rm(file());
    await rename(away(), file());
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges by itself also when a Stop was in the way before its last file was half written", async () => {
    const auto = await partlyBack();
    const stopped = w.ending.stopping(w.repo.main, "STORY-1");
    w.clock.advance(LATER);
    await settled(auto);
    expect(m.logs.at(-1)).toBe(`STORY-1 didn't merge on its own: ${STOP_MESSAGES.stopping("STORY-1")}`);
    stopped();
    await writeFile(file(), "");
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    expect(notMergedOf(await w.read())).toBeNull();
    await rm(file());
    await rename(away(), file());
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    stopAll();
  });

  it("still waits when some files are missing while another is half written", async () => {
    const auto = await partlyBack();
    await writeFile(join(w.tree, "more.txt"), "mo");
    for (let i = 0; i < 2; i++) {
      w.clock.advance(LATER);
      await settled(auto);
    }
    expect(notMergedOf(await w.read())).toBeNull();
    expect(m.notices).toHaveLength(1);
    await rm(join(w.tree, "more.txt"));
    await rename(away(), file());
    w.clock.advance(LATER);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  describe("whose files stay missing", () => {
    it("says so on its card, once, and merges by itself when they are back", async () => {
      const auto = await stillMissing();
      expect(notMergedOf(await w.read())?.reason).toBe(missing);
      w.clock.advance(LATER);
      await settled(auto);
      expect(await said()).toEqual([missing]);
      expect(m.notices).toHaveLength(1);
      await rename(away(), file());
      w.clock.advance(LATER);
      await settled(auto);
      expect(isMerged(onFeature())).toBe(true);
      expect(notMergedOf(onFeature())).toBeNull();
      stopAll();
    });

    it("no longer says so on its card once they are back, also when something else then stops it", async () => {
      const auto = await stillMissing();
      await rename(away(), file());
      await writeFile(join(w.tree, "more.txt"), "more\n");
      w.clock.advance(LATER);
      await w.settle();
      await auto.idle();
      expect((await said()).slice(0, 2)).toEqual([missing, null]);
      stopAll();
    });

    it("still says so on its card after a Stop was in the way", async () => {
      const auto = await stillMissing();
      const stopped = w.ending.stopping(w.repo.main, "STORY-1");
      w.clock.advance(LATER);
      await settled(auto);
      expect(m.logs.at(-1)).toContain(STOP_MESSAGES.stopping("STORY-1"));
      expect(notMergedOf(await w.read())?.reason).toBe(missing);
      stopped();
      w.clock.advance(LATER);
      await settled(auto);
      expect(await said()).toEqual([missing]);
      stopAll();
    });

    it("no longer says so once they are back, also when its commit wasn't checked yet", async () => {
      const auto = await stillMissing();
      await rename(away(), file());
      m.checked = "another commit";
      w.clock.advance(LATER);
      await settled(auto);
      expect(m.logs.at(-1)).toContain(MERGE_MESSAGES.stale("STORY-1"));
      expect(await said()).toEqual([missing, null]);
      stopAll();
    });

    it("leaves its card as it is while a merge in its folder isn't finished", async () => {
      const auto = await stillMissing();
      await rename(away(), file());
      beginMerge(m);
      w.clock.advance(LATER);
      await settled(auto);
      expect(m.notices.at(-1)).toEqual(told(UNFINISHED));
      expect(await said()).toEqual([missing]);
      stopAll();
    });

    it("leaves its card as it is when a rebase had its folder off the branch as the try began", async () => {
      let rebasing = false;
      let refused: unknown = null;
      const auto = await stillMissing(async (dir, id, options) => {
        if (rebasing) {
          rebasing = false;
          w.repo.git(w.tree, "rebase", "--abort");
          m.running = true;
        }
        return m.merges.merge(dir, id, options).catch((err: unknown) => {
          refused = err;
          throw err;
        });
      });
      await rename(away(), file());
      stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
      rebasing = true;
      await settled(auto);
      w.clock.advance(LATER);
      await until(() => !rebasing);
      await settled(auto);
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).not.toBeInstanceOf(FolderWait);
      expect(await said()).toEqual([missing]);
      stopAll();
    });

    it("is tried again, and says so once, after a restart", async () => {
      await stillMissing();
      stopAll();
      const auto = autoMerge();
      for (let i = 0; i < 5; i++) {
        await settled(auto);
        w.clock.advance(LATER);
      }
      await settled(auto);
      expect(await said()).toEqual([missing]);
      await rename(away(), file());
      w.clock.advance(LATER);
      await settled(auto);
      expect(isMerged(onFeature())).toBe(true);
      stopAll();
    });
  });

  it("says on its card that files stay missing also when no Dev Lead started it", async () => {
    await m.start({ remote: false });
    const { storySession } = m.chats;
    m.chats.storySession = () => null;
    await proven("In Review", "src.txt");
    await rename(file(), away());
    const auto = autoMerge();
    m.chats.storySession = storySession;
    for (let i = 0; i < 5; i++) {
      await settled(auto);
      w.clock.advance(LATER);
    }
    await settled(auto);
    expect(m.notices).toEqual([]);
    expect(notMergedOf(await w.read())?.reason).toBe(missing);
    stopAll();
  });

  it("is refused for good when it has changes not committed yet once it is whole, and the Dev Lead is told once", async () => {
    const auto = await partlyBack();
    await rename(away(), file());
    await writeFile(join(w.tree, "more.txt"), "more\n");
    for (let i = 0; i < 4; i++) {
      w.clock.advance(LATER);
      await settled(auto);
    }
    const why = MERGE_MESSAGES.dirty("STORY-1", ["more.txt"]);
    expect(isMerged(onFeature())).toBe(false);
    expect(m.notices.slice(1)).toEqual([told(why)]);
    expect(notMergedOf(await w.read())).toEqual({ head: m.tip(STORY_BRANCH), reason: why });
    stopAll();
  });

  it("tells a click what is missing, and that the folder may still be coming back", async () => {
    await partlyBack();
    stopAll();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(
      MERGE_MESSAGES.incomplete("STORY-1", ["src.txt"]),
    );
  });
});
