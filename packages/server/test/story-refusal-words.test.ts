/**
 * BUG-103: a story action that the disk or git stops says so in plain words, over the real socket: what couldn't be
 * done, the file or folder in the way, and what to do. The system's own text is only in the log. Real services, git
 * and cards; only the Agent SDK, the clock and the disk's rename (refused as Windows does for a file in use) are faked.
 */
import { mkdir, writeFile } from "node:fs/promises";
import type * as FsPromises from "node:fs/promises";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sdk } from "./fake-query.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

const disk = vi.hoisted(() => ({ held: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (!disk.held) return real.rename(...args);
      const [path, dest] = args.map(String);
      const message = `EBUSY: resource busy or locked, rename '${path}' -> '${dest}'`;
      throw Object.assign(new Error(message), { code: "EBUSY", syscall: "rename", path, dest });
    },
  };
});

let w: StoryWorld;
beforeAll(async () => {
  w = await storyWorld({ config: "maxStoryAgents: 5\n" });
});
afterEach(() => {
  disk.held = false;
});
afterAll(() => w.close());

const folder = (name: string) => join(w.repo.main, ".claude", "worktrees", name);
const ask = (method: string, id: string) => w.window.ask(method, { dir: w.repo.main, id });
/** What the user reads when `method` is refused while the card's file is held. */
async function refusedWhileHeld(method: string, id: string): Promise<string> {
  disk.held = true;
  const reply = await ask(method, id);
  disk.held = false;
  return reply.ok === false ? String(reply.error) : "not refused";
}
const inUse = (action: string) =>
  new RegExp(
    `^Couldn't finish ${action} for STORY-5\\. \\S.*STORY-5\\S*\\.md can't be opened or changed\\. Another program may have it open`,
  );

describe("a refused story action (BUG-103)", () => {
  it("Start names the folder in the way and what to do, with git's own text only in the log", async () => {
    const inTheWay = folder("STORY-6-spawn-six");
    await mkdir(inTheWay, { recursive: true });
    await writeFile(join(inTheWay, "notes.txt"), "not Featra's");
    const reply = await ask("story.start", "STORY-6");
    expect(reply.ok).toBe(false);
    expect(String(reply.error).replaceAll("\\", "/")).toBe(
      `Couldn't start STORY-6. ${inTheWay.replaceAll("\\", "/")} already exists. Move it away, or delete it if you don't need it, then try again.`,
    );
    expect(w.logged.join("\n")).toMatch(/git worktree failed: [\s\S]*fatal: /);
  });

  it("Stop and Resume name the card's file and what to do, with the system's text only in the log", async () => {
    expect(await ask("story.start", "STORY-5")).toMatchObject({ ok: true });
    await w.until(() => (w.claude.runs[0]?.heard.length ?? 0) === 1);
    const run = w.claude.runs[0]!;
    run.say(sdk.init("claude-sonnet-5-5", "session-5"), sdk.start("m1"), sdk.delta("Working."));

    const stop = await refusedWhileHeld("story.stop", "STORY-5");
    expect(stop).toMatch(inUse("Stop"));
    expect(stop).not.toContain("EBUSY");
    expect(w.logged).toContainEqual(expect.stringMatching(/^story\.stop failed: EBUSY: /));

    expect(await ask("story.stop", "STORY-5")).toMatchObject({ ok: true });
    run.say(sdk.failure());
    await w.until(async () => (await w.sessions()).find((c) => c.story?.id === "STORY-5")?.running === false);
    const resume = await refusedWhileHeld("story.resume", "STORY-5");
    expect(resume).toMatch(inUse("Resume"));
    expect(resume).not.toContain("EBUSY");
    expect(w.logged).toContainEqual(expect.stringMatching(/^story\.resume failed: EBUSY: /));

    expect(await ask("story.resume", "STORY-5")).toMatchObject({ ok: true });
  });
});
