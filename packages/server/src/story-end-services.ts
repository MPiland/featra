/**
 * How stories end, wired: merged into their feature (STORY-12), on their own while the project's auto-merge is on
 * (STORY-59), or abandoned (STORY-58). A story that is ending takes no message, Send back or Resume, since its session
 * is about to end, and its dev server stops before its worktree goes (STORY-25).
 */
import { createAutoMerge, type AutoMergeDeps } from "./auto-merge.ts";
import type { CardLane } from "./card-lane.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import type { Timers } from "./inbox.ts";
import { readAutoMerge } from "./mcp-enabled.ts";
import { recordNotMerged } from "./not-merged-record.ts";
import { createStoryAbandon, type StoryAbandonDeps } from "./story-abandon.ts";
import type { StoryEnding } from "./story-ending.ts";
import { createStoryMerge, type StoryMergeDeps } from "./story-merge.ts";

export interface StoryEndServicesDeps {
  scan: StoryMergeDeps["scan"];
  read: StoryMergeDeps["read"];
  observe: AutoMergeDeps["observe"];
  fresh: AutoMergeDeps["fresh"];
  allowed: AutoMergeDeps["allowed"];
  now: () => Date;
  lane: CardLane;
  log: (message: string) => void;
  /** The app's data folder, whose settings hold the auto-merge default. */
  dataDir: string | undefined;
  settings: StoryMergeDeps["settings"] & StoryAbandonDeps["settings"];
  chats: StoryMergeDeps["chats"] & StoryAbandonDeps["chats"] & AutoMergeDeps["chats"];
  checkedHead: StoryMergeDeps["checkedHead"];
  prComing: NonNullable<StoryMergeDeps["prComing"]>;
  prOpening: NonNullable<StoryMergeDeps["prOpening"]>;
  stopOpening: NonNullable<StoryAbandonDeps["stopOpening"]>;
  onGithubMerge: NonNullable<StoryMergeDeps["onGithubMerge"]>;
  outside: NonNullable<StoryMergeDeps["outside"] & StoryAbandonDeps["outside"]>;
  gh: GithubPrDeps;
  /** The clock of auto-merge's tries after GitHub stopped one. */
  timers: Timers;
  /** The stories being merged or abandoned, which the PRs' openings share (BUG-97). */
  ending: StoryEnding;
}

export function createStoryEndServices(deps: StoryEndServicesDeps) {
  const { scan, now, lane, log, settings, chats, gh, ending, stopOpening } = deps;
  const merges = createStoryMerge({
    scan,
    read: deps.read,
    now,
    lane,
    log,
    settings,
    chats,
    checkedHead: deps.checkedHead,
    ...gh,
    ending,
    prComing: deps.prComing,
    prOpening: deps.prOpening,
    onGithubMerge: deps.onGithubMerge,
    outside: deps.outside,
  });
  const autoMerges = createAutoMerge({
    observe: deps.observe,
    fresh: deps.fresh,
    allowed: deps.allowed,
    enabled: readAutoMerge(deps.dataDir),
    merge: merges.merge,
    chats,
    record: (dir, id, tried, reason) => recordNotMerged({ scan, lane, now }, dir, id, tried, reason),
    log,
    timers: deps.timers,
    dataDir: deps.dataDir,
  });
  const { outside } = deps;
  const abandons = createStoryAbandon({
    scan,
    read: deps.read,
    now,
    lane,
    settings,
    chats,
    ...gh,
    ending,
    stopOpening,
    outside,
  });
  return { busy: ending.busy, merges, autoMerges, abandons };
}
