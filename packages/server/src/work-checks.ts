/**
 * The checks of a project's work in review: a story's in its worktree (STORY-56), a bug's at its own commit
 * (STORY-100). One runner, so at most `limit` commands run at once across both. Check checkouts a quit left behind,
 * a bug's and a feature's, go when their project opens (ADR 0068).
 */
import { ID_PREFIX, parseId, type CardChecks } from "@featra/work-format";
import { createBugChecks, type BugChecksDeps } from "./bug-checks.ts";
import { createCommandRunner } from "./check-runner.ts";
import { ownedIn } from "./card-actions.ts";
import { createMergeGit } from "./merge-git.ts";
import { createStoryChecks, type StoryChecksDeps } from "./story-checks.ts";
import { BUG_CHECKS_PREFIX, createCheckoutSweep, FEATURE_CHECKS_PREFIX } from "./temp-checkout.ts";

export type WorkChecksDeps = Omit<StoryChecksDeps, "runner"> &
  Omit<BugChecksDeps, "runner"> & {
    /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
    read?: StoryChecksDeps["scan"];
  };

export function createWorkChecks(deps: WorkChecksDeps) {
  const runner = createCommandRunner(deps.limit, deps.timeoutMs, deps.checkTimers);
  const stories = createStoryChecks({ ...deps, runner });
  const bugs = createBugChecks({ ...deps, runner });
  const prefixes = [BUG_CHECKS_PREFIX, FEATURE_CHECKS_PREFIX];
  const sweep = createCheckoutSweep(createMergeGit(deps.gitCommand), prefixes, deps.log);
  const sweepOpen = () => sweep.sweep(deps.allowed.dirs());
  const stopSweeping = deps.allowed.onChange(sweepOpen);
  sweepOpen();
  return {
    checksFor: (dir: string, id: string): CardChecks | undefined =>
      stories.checksFor(dir, id) ?? bugs.checksFor(dir, id),
    settledHead: (...args: Parameters<typeof stories.settledHead>) => stories.settledHead(...args),
    /**
     * Runs the checks of card `id` again now (the card's Run checks): a bug's at its own commit, else a story's. A bug
     * whose card is gone with its branch is known by its id, which the server gave it (ADR 0002).
     */
    async rerun(dir: string, id: string): Promise<null> {
      const card = ownedIn(await (deps.read ?? deps.scan)(dir), id)?.owned.card;
      const bug = card ? card.type === "bug" : parseId(id)?.prefix === ID_PREFIX.bug;
      return bug ? bugs.rerun(dir, id) : stories.rerun(dir, id);
    },
    focus: bugs.focus,
    async idle() {
      await stories.idle();
      await bugs.idle();
      await sweep.idle();
    },
    close() {
      stopSweeping();
      stories.close();
      bugs.close();
    },
  };
}

export type WorkChecks = ReturnType<typeof createWorkChecks>;
