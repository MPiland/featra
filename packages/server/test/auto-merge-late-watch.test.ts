/**
 * Auto-merge of a story whose rebase was cancelled, while the system reports files changing late. A scan reuses what
 * git said last until then (ADR 0016), so nothing is tried yet, and nothing may be forgotten: the report alone has the
 * story merge. The real auto-merge, merge, scanner and watches, and real git; the chat manager and the clock are faked,
 * and the test holds the system's reports.
 */
import { watch, type WatchListener, type WatchOptions } from "node:fs";
import { expect, it } from "vitest";
import { errorMessage, isMerged } from "@featra/work-format";
import { ownCommit } from "../src/own-commits.ts";
import type { WatchFolder } from "../src/work-watch.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { stops } from "./unfinished-states.ts";
import { until } from "./until.ts";

/** The reports held, once a test holds them. */
let held: (() => void)[] | null = null;
const watchFolder = ((path: string, options: WatchOptions, heard: WatchListener<string>) =>
  watch(path, options, (type, name) => {
    const report = () => heard(type, name as string | null);
    if (held) held.push(report);
    else report();
  })) as WatchFolder;
const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld({ watchFolder });

it("merges a story by itself once the system reports that its rebase was cancelled, however late", async () => {
  await m.start({ remote: false });
  await proven();
  stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
  const tries: string[] = [];
  const auto = autoMerge(async (...asked) => {
    try {
      const merged = await m.merges.merge(...asked);
      tries.push("merged");
      return merged;
    } catch (err) {
      tries.push(errorMessage(err));
      throw err;
    }
  });
  await settled(auto);
  const reports: (() => void)[] = (held = []);
  // Git is read once more, so the rebase is what the watch knows, and only a report can change that.
  ownCommit(null);
  await settled(auto);

  w.repo.git(w.tree, "rebase", "--abort");
  await until(() => reports.length > 0);
  await settled(auto);
  expect(tries).toEqual([]);
  expect(isMerged(onFeature())).toBe(false);

  held = null;
  for (const report of reports) report();
  // The clock stands still: no timer of auto-merge has it tried.
  await until(() => tries.length > 0);
  await settled(auto);
  expect(tries).toEqual(["merged"]);
  expect(isMerged(onFeature())).toBe(true);
  stopAll();
});
