/**
 * BUG-61: a story a UAT failure reopened is started right after, though no file watcher heard the ref move. The reopen
 * is Featra's own commit onto the feature's branch, which nobody has checked out; the start's read must see the story
 * reopened, not the Done card git said last time. The world of the UAT tests (uat-world.ts) with a file watcher that
 * never fires, and the real story start; the chat manager is the world's fake, and records the story chat it starts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scenariosOf, type Scenario } from "@featra/work-format";
import type { StoryStartOpts } from "../src/chat-stories.ts";
import { createStorySpawn } from "../src/story-spawn.ts";
import { LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";
import { silentWatch } from "./watch-spy.ts";

const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld({ watchFolder: silentWatch });
  await w.start();
  w.others = LEAD_CHATS;
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
});

describe("starting a story a UAT failure just reopened", () => {
  it("starts it, with no git event heard", async () => {
    const title = scenariosOf(w.onBranch())[0]!.title;
    await w.uat.result({ dir: w.repo.main, id: "FEAT-1", scenario: 0, title, result: "failed", note: "No home" });
    await w.uat.routeFailure(w.repo.main, { feature: "FEAT-1", scenario: title, to: "story", story: "STORY-1" }, LEAD);
    const starts: StoryStartOpts[] = [];
    const spawns = createStorySpawn({
      scan: w.watches.scan,
      now: () => new Date("2026-12-08T10:00:00Z"),
      lane: w.lane,
      chats: {
        startStory: async (opts) => {
          starts.push(opts);
          return { chat: "story-chat", queued: false };
        },
        queuedStory: () => false,
      },
    });
    await expect(spawns.spawn(w.repo.main, { story: "STORY-1" }, LEAD)).resolves.toEqual({
      chat: "story-chat",
      queued: false,
    });
    expect(starts.map((s) => s.story)).toEqual([expect.objectContaining({ id: "STORY-1", parent: LEAD })]);
  });
});
