/**
 * BUG-34: starting a story while another git holds, and never lets go of, the lock on a branch the start writes: the
 * story's new branch (`worktree add -b`), or the feature branch a story added late is committed onto (`update-ref`).
 * The start waits for it as every git write does (git-locks.test.ts), then says so in one line and leaves nothing
 * behind. Real services, sockets, git and lock files; only the Agent SDK and the clock are faked.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { storyBranchName } from "@featra/work-format";
import { GIT_BUSY } from "../src/git-run.ts";
import { SPAWN_MESSAGES } from "../src/story-spawn.ts";
import { story, storyWorld, type StoryWorld } from "./story-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

let w: StoryWorld;
beforeAll(async () => {
  w = await storyWorld({ config: "maxStoryAgents: 10\n" });
});
afterAll(() => w.close());

const FEATURE = "feature/2-delegation";
const start = (id: string) => w.window.ask("story.start", { dir: w.repo.main, id });
const branches = () => w.repo.git(w.repo.main, "branch", "--format=%(refname:short)").split("\n");
const held: string[] = [];
/** Another git takes `branch`'s lock, as one writing that ref does, and keeps it until the test ends. */
function hold(branch: string) {
  const lock = join(w.repo.main, ".git", "refs", "heads", `${branch}.lock`);
  mkdirSync(dirname(lock), { recursive: true });
  writeFileSync(lock, "");
  held.push(lock);
}
afterEach(() => {
  for (const lock of held.splice(0)) rmSync(lock, { force: true });
});

describe("starting a story while another git keeps a branch's lock (BUG-34)", () => {
  it("says git is busy in one line, and makes no worktree, when the story's new branch stays locked", async () => {
    const branch = storyBranchName({ id: "STORY-10", title: "Spawn 10" });
    hold(branch);
    const reply = await start("STORY-10");
    expect(reply).toMatchObject({ ok: false, error: SPAWN_MESSAGES.failed("STORY-10", GIT_BUSY) });
    expect(existsSync(join(w.repo.main, ".claude", "worktrees", "STORY-10-spawn-10"))).toBe(false);
    expect(branches()).not.toContain(branch);
  });

  it("says git is busy in one line when the feature branch a late story's card goes onto stays locked", async () => {
    await w.repo.write(w.repo.main, story("STORY-40", "Came late"));
    w.repo.commit(w.repo.main, "a late story");
    const tip = w.repo.git(w.repo.main, "rev-parse", FEATURE);
    hold(FEATURE);
    const reply = await start("STORY-40");
    expect(reply).toMatchObject({ ok: false, error: SPAWN_MESSAGES.failed("STORY-40", GIT_BUSY) });
    expect(w.repo.git(w.repo.main, "rev-parse", FEATURE)).toBe(tip);
    expect(branches()).not.toContain(storyBranchName({ id: "STORY-40", title: "Came late" }));
  });
});

describe("a post-checkout hook that fails, naming a lock (BUG-34 review)", () => {
  withoutInheritedGitConfig();
  it("runs once, its own error is said, and the worktree it was run in is taken back", async () => {
    const hooks = join(w.repo.root, "hooks");
    const count = join(w.repo.root, "hook-runs.txt").replace(/\\/g, "/");
    mkdirSync(hooks, { recursive: true });
    // The project's hook fails, printing a lock as git would: its output isn't git's, so nothing runs it again.
    const say = "fatal: Unable to create '$PWD/yarn.lock': File exists.";
    writeFileSync(join(hooks, "post-checkout"), `#!/bin/sh\necho ran >> "${count}"\necho "${say}" >&2\nexit 1\n`, {
      mode: 0o755,
    });
    w.repo.git(w.repo.main, "config", "core.hooksPath", hooks.replace(/\\/g, "/"));
    try {
      const reply = await start("STORY-11");
      expect(reply).toMatchObject({ ok: false, error: expect.stringContaining("yarn.lock': File exists.") });
      expect(readFileSync(count, "utf8").trim().split("\n")).toEqual(["ran"]);
      expect(existsSync(join(w.repo.main, ".claude", "worktrees", "STORY-11-spawn-11"))).toBe(false);
      expect(branches()).not.toContain(storyBranchName({ id: "STORY-11", title: "Spawn 11" }));
    } finally {
      w.repo.git(w.repo.main, "config", "--unset", "core.hooksPath");
    }
  });
});
