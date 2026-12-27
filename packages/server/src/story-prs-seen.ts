/**
 * What story PRs (STORY-11) follow of a project between scans: each story's review state, PR and owner, and the
 * project's PR settings. A move into review is judged against the last scan that had the story and could read its owner's
 * copy (BUG-23, BUG-24).
 */
import { checksApply, isHeld, isMerged, stageCategory, type Card } from "@featra/work-format";
import { locationKey } from "./collect.ts";
import type { Scan } from "./work-scan.ts";

/** A story as story PRs follow it. */
export interface Followed {
  id: string;
  inReview: boolean;
  /** Accepted, but not merged. */
  done: boolean;
  pr: string | null;
  /** Its owner copy is its own worktree, where the branch is pushed from. */
  worktree: boolean;
  /**
   * Featra owes it a PR (BUG-97): story PRs open by themselves, and it is in review in its own worktree with none on its
   * card, neither held nor merged. Read from the card and the settings each time, so a restart changes nothing.
   */
  owed: boolean;
  /** The commit its branch is at, when the scan knows it. */
  head: string | null;
}

export interface ProjectSeen {
  minutes: number;
  stories: Followed[];
}

/** The key of story `id` of the project at `dir` in the per-story maps; every key of a project starts `keyOf(dir, "")`. */
export const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

/** The branch a story's PR goes into: its feature's branch, else the project's base branch. */
export const baseOf = (scan: Scan, card: Card) =>
  (card.parent && scan.collected.state.features[card.parent]?.branch) || scan.collected.git.baseBranch;

/** Story `id` as story PRs follow it in `scan`; undefined when it isn't followed. */
export const followedOf = (scan: Scan, id: string) => seenOf(scan).stories.find((s) => s.id === id);

export function seenOf(scan: Scan | null): ProjectSeen {
  if (!scan) return { minutes: 2, stories: [] };
  const { config } = scan.collected;
  // A story whose owner's copy can't be read is left out: the copy shown may be stale, so the last real state stands
  // (BUG-24).
  const stories = scan.resolution.cards.flatMap(({ card, owner, ownerUnread }): Followed[] => {
    if (card.type !== "story" || ownerUnread) return [];
    const { id, pr } = card;
    const inReview = checksApply(card, config);
    const done = stageCategory(card.status, config) === "done" && !isMerged(card);
    const worktree = owner.kind === "worktree";
    const owed = config.openStoryPrs && inReview && worktree && !pr && !isHeld(card) && !isMerged(card);
    const head = scan.collected.heads.get(locationKey(owner)) ?? null;
    return [{ id, inReview, done, pr, worktree, owed, head }];
  });
  return { minutes: config.prRefreshMinutes, stories };
}

/**
 * Tells which stories of each look at a project moved into review since the last look that had them. A scan that caught
 * a card mid-write leaves its story out; that isn't the story leaving, so its move is still told later (BUG-23).
 */
export function reviewMoves() {
  const known = new Map<string, Followed>();
  return (next: ProjectSeen): Followed[] => {
    const moved = next.stories.filter((s) => s.inReview && known.get(s.id)?.inReview === false);
    for (const story of next.stories) known.set(story.id, story);
    return moved;
  };
}
