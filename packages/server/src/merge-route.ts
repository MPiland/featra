/**
 * Asks GitHub once for a merge and decides by it (BUG-92, ADR 0074). Every merge goes through here: a story's Merge,
 * request_merge and auto-merge, and a feature's Merge to main, Approve and merge after UAT. The rule is work-format's
 * `mergeRoute`; this adds the project's detection, and the errors a merge that waits on GitHub throws.
 */
import {
  GITHUB_COPY,
  GITHUB_NEEDS,
  mergeRoute,
  needPasses,
  type GithubDetection,
  type GithubNeed,
  type GithubUse,
  type MergeRoute,
  type ProjectConfig,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { CheckSettings } from "./check-settings.ts";

/** What GitHub answered for a project, once: whether it is usable, and how an item of the project merges by it. */
export interface MergeRoutes {
  usable: boolean;
  /** Whether Featra couldn't tell if GitHub is usable. */
  unknown: boolean;
  of: (config: Pick<ProjectConfig, "checksWhere">, pr: string | null) => MergeRoute;
}

const UNKNOWN_USE: GithubUse = { usable: false, unknown: true, missing: GITHUB_COPY.unchecked };
const UNKNOWN_FOUND: GithubDetection = { remote: false, workflows: false, public: null, unknown: true };

export async function mergeRoutes(
  settings: Pick<CheckSettings, "github" | "githubUse">,
  dir: string,
): Promise<MergeRoutes> {
  const [use, found] = await Promise.all([
    settings.githubUse(dir).catch(() => UNKNOWN_USE),
    settings.github(dir).catch(() => UNKNOWN_FOUND),
  ]);
  return {
    usable: use.usable,
    unknown: use.unknown === true,
    of: (config, pr) => mergeRoute({ use, found }, config.checksWhere, pr),
  };
}

/**
 * A merge that waits for something other than the item's own commits. Its message is for the user's click, which isn't
 * tried again; `retrying` is for a merge Featra makes itself, which is.
 */
export class MergeWait extends ApiError {
  readonly retrying: string;
  /** Whether it may pass with nothing for the user to do, so it is tried again soon. */
  readonly passes: boolean;
  constructor(click: string, retrying = click, passes = true) {
    super(click);
    this.retrying = retrying;
    this.passes = passes;
  }
}

/**
 * A merge that waits for a folder: the story's own, in the middle of something (BUG-98), or one that is missing
 * (BUG-102) or only partly there (BUG-118). It isn't the story's own refusal (`StoryRefusal`): one would stand until
 * another commit, and a merge that is cancelled, or a folder that comes back, makes none. `forAgent` says it to an agent,
 * and `retrying` to a merge that is tried again, which says each reason once.
 */
export class FolderWait extends MergeWait {
  override readonly forAgent: string;
  constructor(why: string, forAgent = why, retrying = why) {
    super(why, retrying);
    this.forAgent = forAgent;
  }
}

/**
 * A merge that waits for the story's open PR to go into its feature again, whose base someone changed on GitHub
 * (BUG-104). Like a folder's, it isn't the story's own refusal: changing the base back makes no commit. `forAgent` is
 * for the Dev Lead whose request_merge it stopped.
 */
export class BaseWait extends MergeWait {
  override readonly forAgent: string | null;
  constructor(click: string, retrying = click, forAgent: string | null = null) {
    super(click, retrying, false);
    this.forAgent = forAgent;
  }
}

/** A merge refused because of GitHub, not of the item: it says nothing of its checks (BUG-88). */
export class GithubWait extends MergeWait {}

/**
 * GitHub took the merge, and what came of it isn't known (BUG-113). It may have merged, so nothing may be committed to
 * the branch now: what the user approved is kept, and settles it once GitHub says.
 */
export class AskedWait extends GithubWait {}

/** GitHub took the merge but hasn't made it, as behind a merge queue (BUG-113): looked at again at the next poll. */
export class QueuedWait extends AskedWait {
  constructor(click: string, retrying: string) {
    super(click, retrying, false);
  }
}

/** The merge waits on `need`. */
export const githubNeeded = (need: GithubNeed) =>
  new GithubWait(GITHUB_NEEDS[need].click, GITHUB_NEEDS[need].waiting, needPasses(need));

/** Why a click that needs GitHub is refused where `use` says it isn't usable. */
export const unusableRefusal = (use: GithubUse, otherwise: string) =>
  use.unknown ? githubNeeded("unchecked") : new ApiError(use.missing ?? otherwise);
