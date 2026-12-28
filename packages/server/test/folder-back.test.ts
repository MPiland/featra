/**
 * A story's folder that was away comes back (BUG-116). Linux's file watchers stay silent for good once their folder is
 * deleted, so the watches must start new ones. The real scanner, watches, auto-merge, merge and git; the file watcher
 * behaves as on Linux on every system, and GitHub, the chats and the clock are faked.
 */
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, setStatus } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";
import { until } from "./until.ts";
import { linuxRename, linuxWatch } from "./watch-spy.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld({
  watchFolder: linuxWatch,
  recursive: "folders",
});
const away = () => join(w.repo.root, "away");

describe("a story's folder that is back", () => {
  it("is watched again: an edit of its card shows by itself", async () => {
    await m.start({ remote: false });
    await m.verified();
    const seen: (string | undefined)[] = [];
    const { stop } = await w.watches.observe(
      w.repo.main,
      (scan) => scan?.resolution.cards.find((c) => c.card.id === "STORY-1")?.card.status,
      (status) => seen.push(status),
    );
    await move(w.tree, away());
    await w.settle();
    await move(away(), w.tree);
    await w.settle();
    expect(seen.at(-1)).toBe("In Review");

    // More than one: a scan still to come from the move itself could show the first.
    for (const status of ["Acceptance", "In Review", "Acceptance"] as const) {
      await w.repo.write(w.tree, setStatus(await w.read(), status, "user", w.clock.now().toISOString()));
      await until(() => seen.at(-1) === status);
    }
    stop();
  });

  it.each([
    { how: "deleted and put back", go: move, read: true },
    { how: "deleted and put back at once", go: move, read: false },
    { how: "renamed away and back", go: linuxRename, read: true },
    { how: "renamed away and back at once", go: linuxRename, read: false },
  ])("shows its edits again once $how", async ({ go, read }) => {
    await m.start({ remote: false });
    await m.verified();
    const seen: (string | undefined)[] = [];
    const { stop } = await w.watches.observe(
      w.repo.main,
      (scan) => scan?.resolution.cards.find((c) => c.card.id === "STORY-1")?.card.status,
      (status) => seen.push(status),
    );
    await go(w.tree, away());
    if (read) await w.settle();
    await go(away(), w.tree);
    for (const status of ["Acceptance", "In Review", "Acceptance"] as const) {
      await w.repo.write(w.tree, setStatus(await w.read(), status, "user", w.clock.now().toISOString()));
      await until(() => seen.at(-1) === status);
    }
    expect(seen.at(-1)).toBe("Acceptance");
    stop();
  });

  it("is said to be missing also when the project was read while its card was gone and the folder wasn't yet", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const auto = autoMerge();
    await settled(auto);
    // BUG-120: a folder goes file by file, here its card first.
    await cp(w.tree, away(), { recursive: true });
    await rm(join(w.tree, ".featra"), { recursive: true });
    await settled(auto);
    await rm(w.tree, { recursive: true, maxRetries: 20, retryDelay: 100 });
    await settled(auto);
    m.running = false;
    m.chatsChanged();
    await auto.idle();
    expect(m.notices).toEqual([
      {
        chat: LEAD,
        notice: {
          story: "STORY-1",
          outcome: "not merged",
          summary: `${FEATURE_BRANCH}, on its own. ${missingForAgent(w.tree)}`,
        },
      },
    ]);

    await move(away(), w.tree);
    await until(() => m.notices.length > 1);
    await auto.idle();
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("isn't tried, nor said to be missing, when its branch deleted its card before the folder went (BUG-120)", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    let tries = 0;
    const auto = autoMerge((...args) => {
      tries++;
      return m.merges.merge(...args);
    });
    await settled(auto);
    await rm(join(w.tree, ".featra"), { recursive: true });
    await settled(auto);
    w.repo.commit(w.tree, "drop the card");
    await settled(auto);
    m.running = false;
    m.chatsChanged();
    await settled(auto);
    await rm(w.tree, { recursive: true, maxRetries: 20, retryDelay: 100 });
    await settled(auto);
    m.chatsChanged();
    await settled(auto);
    expect(m.notices).toEqual([]);
    expect(tries).toBe(0);
    stopAll();
  });

  it("isn't tried while only its card is gone from its folder (BUG-120)", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    let tries = 0;
    const auto = autoMerge((...args) => {
      tries++;
      return m.merges.merge(...args);
    });
    await settled(auto);
    await rm(join(w.tree, ".featra"), { recursive: true });
    await settled(auto);
    m.running = false;
    m.chatsChanged();
    await settled(auto);
    expect(tries).toBe(0);
    expect(m.logs).toEqual([]);
    stopAll();
  });

  it("merges on its own, also when the project was read while only part of the folder was back", async () => {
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

    await cp(join(away(), ".git"), join(w.tree, ".git"));
    await settled(auto);
    await move(away(), w.tree);
    // Auto-merge's own timer has nothing to try: only hearing the rest of the folder arrive brings the story back.
    w.clock.advance(2 * MINUTE);
    await until(() => m.notices.length > 1);
    await auto.idle();
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });
});
