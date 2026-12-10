/**
 * BUG-61: right after a story starts, the project's next read sees it in its new worktree, though no file watcher heard
 * git move (as on macOS, late). A story added after its feature started is first committed onto the feature's branch,
 * which nobody has checked out (`update-ref`), and then its worktree and branch are made; a read reusing git's last
 * answer would still have the story in main and the feature's branch at its old tip, so a bug filed under the feature
 * right after would be refused as "moved". The world of the UAT tests (uat-world.ts) with UAT off and a file watcher
 * that never fires, and the real story start; only its chat is faked, which runs the start's preparation as the chat
 * manager does.
 */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storyBranchName } from "@featra/work-format";
import { createBugFiling } from "../src/bug-filing.ts";
import { ownedIn } from "../src/card-actions.ts";
import type { StoryPrep } from "../src/chat-stories.ts";
import { createStorySpawn } from "../src/story-spawn.ts";
import { card } from "./card-repo.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";
import { silentWatch } from "./watch-spy.ts";

const now = () => new Date("2026-12-08T10:00:00Z");
let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld({ watchFolder: silentWatch });
  await w.start({ yaml: "" });
  w.others = LEAD_CHATS;
});

afterEach(async () => {
  await w.dispose();
});

describe("a story added after its feature started, just started", () => {
  it("is read in its worktree at once, and a bug filed under the feature right after goes onto its branch", async () => {
    const story = card("STORY-3", "story", "FEAT-1", "Ready", { title: "Sign out" });
    await w.repo.write(w.repo.main, story);
    await w.settle();
    const prep = {
      chat: "story-chat",
      role: { id: "developer", provider: "claude" },
      settings: { model: "test-model", effort: "medium" },
      spot: { folder: (_top: string, name: string) => join(w.repo.root, name), ignore: null },
    } as unknown as StoryPrep;
    const spawns = createStorySpawn({
      scan: w.watches.scan,
      now,
      lane: w.lane,
      chats: {
        queuedStory: () => false,
        startStory: async (opts) => {
          await opts.prepare(prep);
          return { chat: "story-chat", queued: false };
        },
      },
    });
    await spawns.spawn(w.repo.main, { story: "STORY-3" }, LEAD);

    const read = await w.watches.scan(w.repo.main);
    expect(ownedIn(read, "STORY-3")?.owned.owner).toMatchObject({ kind: "worktree", branch: storyBranchName(story) });
    const bugs = createBugFiling({ scan: w.watches.scan, now, lane: w.lane });
    const report = { title: "Saves twice", description: "Saves twice, every time.", cause: null };
    const bug = await bugs.file(w.repo.main, report, "feature:FEAT-1", "user");
    const scan = await w.watches.scan(w.repo.main);
    expect(ownedIn(scan, bug.id)?.owned.owner).toEqual({ kind: "feature", branch: BRANCH });
  });
});
