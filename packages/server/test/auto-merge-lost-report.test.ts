/**
 * Auto-merge of a story whose rebase was cancelled, when the system never reports it (BUG-129). A scan reuses what git
 * said last until a report comes (ADR 0016), so a timed try reads git again itself. The real auto-merge, merge, scanner
 * and watches, and real git; the chat manager and the clock are faked, and the test loses the system's reports.
 */
import { watch, type WatchListener, type WatchOptions } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { isMerged } from "@featra/work-format";
import { ownCommit } from "../src/own-commits.ts";
import type { WatchFolder } from "../src/work-watch.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { stops, UNFINISHED } from "./unfinished-states.ts";

/** Whether the system's reports are lost. */
let losing = false;
const watchFolder = ((path: string, options: WatchOptions, heard: WatchListener<string>) =>
  watch(path, options, (type, name) => {
    if (!losing) heard(type, name as string | null);
  })) as WatchFolder;
const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld({ watchFolder });
afterEach(() => {
  stopAll();
  losing = false;
});

/** How often auto-merge had git read again. */
let asked = 0;
const fresh = async (dir: string) => {
  asked++;
  await w.watches.fresh(dir);
};

it("merges a story by itself at a timed try, also when no report says that its rebase was cancelled", async () => {
  await m.start({ remote: false });
  m.running = true;
  await proven();
  const auto = autoMerge(undefined, undefined, undefined, undefined, undefined, fresh);
  await settled(auto);
  stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
  losing = true;
  // Git is read once more, so the rebase is what the watch knows, and only a report would change that.
  ownCommit(null);
  await settled(auto);
  m.running = false;
  auto.recheck();
  await settled(auto);
  expect(m.notices.map((n) => n.notice.summary)).toEqual([expect.stringContaining(UNFINISHED)]);

  // The first timed try finds it as it was.
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(isMerged(onFeature())).toBe(false);
  w.repo.git(w.tree, "rebase", "--abort");
  await settled(auto);
  expect(isMerged(onFeature())).toBe(false);
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
  // Once for each timed try, and none for the scans in between.
  expect(asked).toBe(2);
});

it("doesn't have git read again in a project where nothing waits", async () => {
  asked = 0;
  await m.start({ remote: false });
  await m.verified();
  const auto = autoMerge(undefined, undefined, undefined, undefined, undefined, fresh);
  for (let i = 0; i < 30; i++) {
    await settled(auto);
    w.clock.advance(2 * MINUTE);
  }
  expect(asked).toBe(0);
});

it("goes on trying when git couldn't be read again at a timed try", async () => {
  await m.start({ remote: false });
  m.running = true;
  await proven();
  let fails = 0;
  const auto = autoMerge(undefined, undefined, undefined, undefined, undefined, async (dir) => {
    if (fails++ === 0) throw new Error("git is busy");
    await w.watches.fresh(dir);
  });
  await settled(auto);
  stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
  losing = true;
  ownCommit(null);
  await settled(auto);
  m.running = false;
  auto.recheck();
  await settled(auto);
  w.repo.git(w.tree, "rebase", "--abort");

  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(fails).toBe(1);
  expect(isMerged(onFeature())).toBe(false);
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(fails).toBe(2);
  expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
});
