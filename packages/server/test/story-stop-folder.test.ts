/**
 * BUG-157: a story's agent can be stopped while the story's folder is missing, or has lost its files, or its card's file
 * is broken. Its card can't be marked then, which the answer says with what is wrong; before, Stop said the card was gone
 * and the agent ran on. Real services, sockets, git and cards; only the Agent SDK and the clock are faked.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ownerUnreadReason, STOP_MESSAGES } from "@featra/work-format";
import { filesMissing, folderMissing } from "../src/folder-missing.ts";
import { sdk } from "./fake-query.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
beforeAll(async () => {
  w = await storyWorld();
});
afterAll(() => w.close());

it.each([
  ["folder is missing", "STORY-9", "STORY-9-spawn-9", ""],
  ["folder has lost its files", "STORY-10", "STORY-10-spawn-10", ".featra"],
  ["card is broken", "STORY-11", "STORY-11-spawn-11", "card"],
])("Stop ends the turn of a story whose %s, and says why its card isn't marked", async (_how, id, name, lost) => {
  const ask = (method: string) => w.window.ask(method, { dir: w.repo.main, id });
  const before = w.claude.runs.length;
  expect(await ask("story.start")).toMatchObject({ ok: true });
  await w.until(() => (w.claude.runs[before]?.heard.length ?? 0) === 1);
  const run = w.claude.runs[before]!;
  run.say(sdk.init("claude-sonnet-5-5", id), sdk.start("m1"), sdk.delta("Working on it."));
  const folder = join(w.repo.main, ".claude", "worktrees", name);
  const first = w.repo.git(w.repo.main, "ls-tree", "--name-only", "feature/2-delegation", ".featra/cards/");
  const path = first.split("\n").find((p) => p.includes(`${id}-`)) ?? "";
  if (lost === "card") await writeFile(join(folder, path), "---\nid: [\n");
  else await rm(join(folder, lost), { recursive: true, force: true });

  const stopping = ask("story.stop");
  // Answered before the turn ends, it ended none.
  await Promise.race([w.until(() => run.interrupts === 1), stopping]);
  expect(run.interrupts).toBe(1);
  run.say(sdk.failure());
  const why =
    lost === "card"
      ? ownerUnreadReason(id)
      : lost
        ? filesMissing(folder, path).message
        : folderMissing(folder, w.repo.main);
  expect(await stopping).toMatchObject({ ok: false, error: `${STOP_MESSAGES.unmarked(id)} ${why}` });
});
