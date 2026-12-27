/**
 * The project's own pre-push hook in the story PR tests (BUG-97): git runs it before each push, so it says how often
 * Featra pushed a story's branch, and what git was told, and can hold a push up or refuse it.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURE_BRANCH, storyCard, type PrWorld } from "./story-prs-world.ts";

const sh = (path: string) => path.replaceAll("\\", "/");

/** Sets the hook. `body` is the shell it runs for a story's branch; `hold` first keeps each push waiting until `release`. */
export function pushHook(w: PrWorld, { body = "", hold = false } = {}) {
  const dir = join(w.repo.root, "push-hooks");
  const [log, env, held] = ["pushes.log", "env.log", "held"].map((name) => join(dir, name)) as [string, string, string];
  mkdirSync(dir, { recursive: true });
  const set = (does: string) =>
    writeFileSync(
      join(dir, "pre-push"),
      `#!/bin/sh\nrefs=$(cat)\nenv > "${sh(env)}"\necho "$refs" >> "${sh(log)}"\ncase "$refs" in *featra/story-*) ${does || ":"} ;; esac\n`,
      { mode: 0o755 },
    );
  // It ends by itself once the folder is gone.
  const waits = `while [ -e "${sh(held)}" ]; do sleep 0.1; done`;
  const holdNext = (then = "") => {
    writeFileSync(held, "");
    set(then ? `${waits}; ${then}` : waits);
  };
  if (hold) holdNext(body);
  else set(body);
  w.repo.git(w.repo.main, "config", "core.hooksPath", sh(dir));
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(0, -1) : []);
  return {
    set,
    hold: () => holdNext(),
    release: () => rmSync(held, { force: true }),
    /** How many pushes of a story's branch git began. */
    count: () => lines().filter((l) => l.includes("featra/story-")).length,
    /** How often git ran the hook: also for a push with nothing to send, which tells it no branch. */
    runs: () => lines().length,
    /** What the last push's git had in its environment. */
    env: () => readFileSync(env, "utf8").split(/\r?\n/),
  };
}

export const MORE = { "STORY-2": "featra/story-2-more", "STORY-3": "featra/story-3-last" } as const;

/** STORY-2 and STORY-3 beside STORY-1, each in review in its own worktree, which it gives. */
export async function moreStories(w: PrWorld, extra: Parameters<typeof storyCard>[1] = {}) {
  const trees = { "STORY-2": "", "STORY-3": "" };
  for (const id of ["STORY-2", "STORY-3"] as const) {
    const branch = MORE[id];
    trees[id] = w.repo.worktree(branch, id.toLowerCase(), FEATURE_BRANCH);
    await w.repo.write(trees[id], storyCard("In Review", { id, branch, ...extra }));
  }
  return trees;
}
