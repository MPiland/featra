/** A real story start for the tests of what happens to its folder (BUG-90, BUG-93); only the chat manager is faked. */
import { join } from "node:path";
import type { StoryPrep } from "../src/chat-stories.ts";
import type { runGit } from "../src/git-run.ts";
import { createStorySpawn, type Prepared } from "../src/story-spawn.ts";
import type { PrWorld } from "./story-prs-world.ts";

/**
 * Starts STORY-2 through the real story start, in a folder inside the repository as Featra does; what it prepared.
 * `gitRun` is how its git runs.
 */
export async function startStory2(w: PrWorld, gitRun?: typeof runGit): Promise<Prepared> {
  let made: Prepared | undefined;
  const prep = {
    chat: "story-chat",
    role: { id: "developer", provider: "claude" },
    settings: { model: "test-model", effort: "medium" },
    spot: { folder: (top: string, name: string) => join(top, ".claude", "worktrees", name), ignore: ".claude/" },
  } as unknown as StoryPrep;
  const spawns = createStorySpawn({
    scan: w.watches.read,
    now: w.clock.now,
    ...(gitRun ? { gitRun } : {}),
    chats: {
      queuedStory: () => false,
      startStory: async (opts) => {
        made = (await opts.prepare(prep)) as Prepared;
        return { chat: "story-chat", queued: false };
      },
    },
  });
  await spawns.start(w.repo.main, "STORY-2");
  return made!;
}
