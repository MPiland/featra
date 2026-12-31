/**
 * A story held while auto-merge waits for files of its folder (BUG-141): the hold doesn't end the wait, so a file only
 * half written when it is let go isn't the story's own change. The real auto-merge, merge, Hold, scanner and watches, and
 * real git; the chat manager and the clock are faked.
 */
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { isMerged, notMergedOf } from "@featra/work-format";
import { createStoryHold } from "../src/story-hold.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
afterEach(stopAll);
const file = () => join(w.tree, "src.txt");
const away = () => join(w.repo.root, "src.txt");

it("merges a story by itself once its files are whole, also when it was held while they came back", async () => {
  await m.start({ remote: false });
  await proven("In Review", "src.txt");
  await rename(file(), away());
  const auto = autoMerge();
  const later = async () => {
    w.clock.advance(2 * MINUTE);
    await settled(auto);
  };
  await settled(auto);
  expect(m.notices).toHaveLength(1);

  const holds = createStoryHold({ scan: w.watches.scan, now: w.clock.now, lane: m.lane });
  await holds.hold(w.repo.main, "STORY-1", true);
  await settled(auto);
  await writeFile(file(), "");
  await later();
  expect(m.notices).toHaveLength(1);
  await holds.hold(w.repo.main, "STORY-1", false);
  await settled(auto);
  expect(isMerged(onFeature())).toBe(false);
  expect(notMergedOf(await w.read())).toBeNull();

  await rm(file());
  await rename(away(), file());
  await later();
  expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
  expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
});

it.each(["while it is held", "once it is let go"])("tells the Dev Lead once when Featra restarts %s", async (when) => {
  await m.start({ remote: false });
  await proven("In Review", "src.txt");
  await rename(file(), away());
  const data = await mkdtemp(join(w.repo.root, "data-"));
  let auto = autoMerge(undefined, data);
  await settled(auto);
  expect(m.notices).toHaveLength(1);
  const restart = async () => {
    auto.close();
    await auto.idle();
    auto = autoMerge(undefined, data);
    await settled(auto);
  };
  const holds = createStoryHold({ scan: w.watches.scan, now: w.clock.now, lane: m.lane });
  await holds.hold(w.repo.main, "STORY-1", true);
  await settled(auto);
  if (when === "while it is held") await restart();
  await holds.hold(w.repo.main, "STORY-1", false);
  await settled(auto);
  await restart();
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(m.notices).toHaveLength(1);

  await rename(away(), file());
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
});
