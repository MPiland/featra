/**
 * The checks of a project's work in review: a story's in its worktree (STORY-56), a bug's at its own commit
 * (STORY-100). One runner, so at most `limit` commands run at once across both.
 */
import { type CardChecks } from "@featra/work-format";
import { createBugChecks, type BugChecksDeps } from "./bug-checks.ts";
import { createCommandRunner } from "./check-requests.ts";
import { ownedIn } from "./card-actions.ts";
import { createStoryChecks, type StoryChecksDeps } from "./story-checks.ts";

export type WorkChecksDeps = Omit<StoryChecksDeps, "runner"> & Omit<BugChecksDeps, "runner">;

export function createWorkChecks(deps: WorkChecksDeps) {
  const runner = createCommandRunner(deps.limit, deps.timeoutMs);
  const stories = createStoryChecks({ ...deps, runner });
  const bugs = createBugChecks({ ...deps, runner });
  return {
    checksFor: (dir: string, id: string): CardChecks | undefined =>
      stories.checksFor(dir, id) ?? bugs.checksFor(dir, id),
    settledHead: (...args: Parameters<typeof stories.settledHead>) => stories.settledHead(...args),
    /** Runs the checks of card `id` again now (the card's Run checks): a bug's at its own commit, else a story's. */
    async rerun(dir: string, id: string): Promise<null> {
      const found = ownedIn(await deps.scan(dir), id);
      return found?.owned.card.type === "bug" ? bugs.rerun(dir, id) : stories.rerun(dir, id);
    },
    focus: bugs.focus,
    async idle() {
      await stories.idle();
      await bugs.idle();
    },
    close() {
      stories.close();
      bugs.close();
    },
  };
}

export type WorkChecks = ReturnType<typeof createWorkChecks>;
