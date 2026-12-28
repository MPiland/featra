/**
 * What Featra does by itself while a worktree's folder is missing (BUG-102): auto-merge waits and tells the Dev Lead, and
 * a story merged on GitHub waits in the Inbox. The real auto-merge, PR poller, merge, settle, scanner, watches and git;
 * GitHub, the chats and the clock are faked.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, notMergedOf, OUTSIDE_COPY } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { bringBack, missing, missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";
import { until } from "./until.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
const away = () => join(w.repo.root, "away");
const held = () => join(w.repo.root, "held");
const shown = () => m.outside.watch(() => {}).items;
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
  await m.outside.idle();
}
async function look() {
  m.outside.focus();
  await m.outside.idle();
}
async function mergedOnGithub() {
  await m.start();
  await m.verified();
  await poll();
  w.repo.git(w.repo.main, "worktree", "add", "-q", held(), FEATURE_BRANCH);
  await w.settle();
  await move(held(), away());
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
  await poll();
}
/** Auto-merge as `start` sets it off, while git refuses every command: its config is broken, and no watch hears it mended. */
async function brokenDuring(start: () => void, auto: ReturnType<typeof autoMerge>) {
  const config = join(w.repo.main, ".git", "config");
  const text = await readFile(config, "utf8");
  await writeFile(config, "[broken\n");
  start();
  await auto.idle();
  await writeFile(config, text);
}
const item = () => ({ story: "STORY-1", notes: [missing(held()), OUTSIDE_COPY.notYet] });

describe("auto-merge of a story whose own folder is missing", () => {
  it("tells the Dev Lead once, and merges once the folder is back", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge();
    await settled(auto);
    await move(w.tree, away());
    m.running = false;
    m.chatsChanged();
    await until(() => m.notices.length > 0);
    const summary = `${FEATURE_BRANCH}, on its own. ${missingForAgent(w.tree)}`;
    const told = { chat: LEAD, notice: { story: "STORY-1", outcome: "not merged", summary } };
    for (let i = 0; i < 3; i++) {
      w.clock.advance(2 * MINUTE);
      await settled(auto);
    }
    expect(m.notices).toEqual([told]);

    await bringBack(away(), w.tree);
    // As in the app, where the clock and the scans go on: a try that can't read the project just then isn't the last.
    for (let i = 0; i < 3; i++) {
      w.clock.advance(2 * MINUTE);
      await settled(auto);
    }
    expect(m.notices, m.logs.join("\n")).toHaveLength(2);
    expect(isMerged(onFeature())).toBe(true);
    expect(notMergedOf(onFeature())).toBeNull();
    stopAll();
  });
});

describe("auto-merge of a story when git can't read the project as it is tried", () => {
  it("merges it later, once its missing folder is back", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge();
    await settled(auto);
    await move(w.tree, away());
    m.running = false;
    m.chatsChanged();
    await until(() => m.notices.length > 0);
    await settled(auto);
    await bringBack(away(), w.tree);
    await brokenDuring(() => w.clock.advance(2 * MINUTE), auto);
    expect(isMerged(onFeature())).toBe(false);

    w.clock.advance(2 * MINUTE);
    await auto.idle();
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    stopAll();
  });

  it("merges it later, with its folder there all along, and tells the Dev Lead only that", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge();
    await settled(auto);
    m.running = false;
    await brokenDuring(() => m.chatsChanged(), auto);
    expect(isMerged(onFeature())).toBe(false);
    expect(m.logs).toHaveLength(1);

    w.clock.advance(2 * MINUTE);
    await auto.idle();
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["merged"]);
    stopAll();
  });
});

describe("a story merged on GitHub while its feature's folder is missing", () => {
  it("waits in the Inbox, and is settled once the folder is back", async () => {
    await mergedOnGithub();
    expect(shown()).toMatchObject([item()]);
    await look();
    expect(shown()).toMatchObject([item()]);
    await poll();
    expect(shown()).toMatchObject([item()]);
    expect(m.treeExists()).toBe(true);
    expect(isMerged(onFeature())).toBe(false);

    await bringBack(away(), held());
    await look();
    expect(shown()).toEqual([]);
    await poll();
    expect(isMerged(onFeature())).toBe(true);
    expect(m.treeExists()).toBe(false);
    expect(shown()).toEqual([]);
  });

  it("goes from the Inbox once the user has git forget the folder, and is settled", async () => {
    await mergedOnGithub();
    expect(shown()).toMatchObject([item()]);
    w.repo.git(w.repo.main, "worktree", "remove", held());
    // By the change to the worktrees alone: the clock stands still, so GitHub isn't read and nothing is settled yet.
    await until(() => shown().length === 0);
    expect(isMerged(onFeature())).toBe(false);
    await poll();
    expect(isMerged(onFeature())).toBe(true);
    expect(shown()).toEqual([]);
  });
});
