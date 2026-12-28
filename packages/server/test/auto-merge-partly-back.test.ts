/**
 * A story's folder that is only partly back when auto-merge tries it (BUG-118): the refusal waits, and isn't the story's
 * own, which would stand until another commit. The real auto-merge, merge, scanner and watches, and real git; the chat
 * manager and the clock are faked.
 */
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES, MERGE_RETRYING, notMergedOf } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";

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
async function partlyBack() {
  await m.start({ remote: false });
  await proven("In Review", "src.txt");
  await rename(file(), away());
  const auto = autoMerge();
  await settled(auto);
  expect(isMerged(onFeature())).toBe(false);
  expect(m.notices).toEqual([told(MERGE_MESSAGES.incompleteAgent("STORY-1", ["src.txt"]))]);
  expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${MERGE_RETRYING.incomplete("STORY-1")}`]);
  expect(notMergedOf(await w.read())).toBeNull();
  return auto;
}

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
