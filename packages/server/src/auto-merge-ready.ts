/** What auto-merge (auto-merge.ts) reads of a project's scan: the stories that would merge on their own, and where they are. */
import { evidenceState, isMerged, mergesOnItsOwn, notMergedOf, type NotMerged } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import { featureBranchOf } from "./merge-settle.ts";
import type { Scan } from "./work-scan.ts";

/** A story that would merge on its own were the setting on: what it merges into, and the commits it is at. */
export interface Candidate {
  id: string;
  into: string;
  /** Its worktree's HEAD, as the scan read it: the commit Merge merges. */
  head: string | null;
  /** The commit its checks last settled on, as its card records it. */
  checked: string | null;
  /** The tip of the feature branch it merges into, as the scan read it. */
  tip: string | null;
  /** Whether its card has a PR: a story refused for having none is tried again once it does (BUG-92). */
  hasPr: boolean;
  /** What its card says of the automatic merge that didn't happen, while that stands (STORY-60). */
  refusal: NotMerged | null;
  /** How many entries its card's history has: each change Featra makes adds one. */
  history: number;
  /** Its folder is off its branch, so this is the story as it was before that (`Ready.others`). */
  off?: true;
}

/** Whether `story`'s card says it didn't merge on its own where it is now: its commit, and for a conflict its feature's tip. */
export const refusedHere = ({ head, tip, refusal }: Candidate) =>
  head !== null && refusal?.head === head && (refusal.tip === undefined || refusal.tip === tip);

/**
 * What auto-merge follows of a project: the stories that could merge, and the setting in effect (the project's own
 * `autoMerge`, else the app default, as the scan's config carries it), which a change to re-checks them.
 */
export interface Ready {
  own: boolean;
  stories: Candidate[];
  /**
   * The other stories that may only look as if they no longer could (BUG-100, `stillKnown`): not merged yet, and in a
   * folder on their branch, also one that has lost their card (BUG-120), or (`off`) in none while git has some folder
   * off its branch, which may be theirs, or in one that is missing (BUG-102).
   */
  others: { id: string; history: number; off: boolean }[];
}

/** The stories of `scan` that merge on their own when the setting is on. */
export function readyOf(scan: Scan | null): Ready {
  if (!scan) return { own: false, stories: [], others: [] };
  const { config } = scan.collected;
  const cards = scan.resolution.cards;
  const stories = cards.flatMap(({ card }): Candidate[] => {
    if (card.type !== "story") return [];
    const found = ownedIn(scan, card.id);
    const into = featureBranchOf(scan, card);
    if (!found || !into) return [];
    const head = scan.collected.heads.get(locationKey(found.owned.owner)) ?? null;
    const feature = cards.find((c) => c.card.id === card.parent)?.card;
    if (!mergesOnItsOwn(found.owned, config, found.root !== null, true, { head, feature })) return [];
    const tip = scan.collected.git.branches.find((b) => b.name === into)?.head ?? null;
    const refusal = notMergedOf(card);
    const checked = evidenceState(card).checkedHead;
    const history = card.history.length;
    return [{ id: card.id, into, head, checked, tip, hasPr: card.pr !== null, refusal, history }];
  });
  const detached = scan.collected.git.trees.some((t) => t.branch === null);
  const picked = new Set(stories.map((c) => c.id));
  const others = cards.flatMap(({ card, owner }) => {
    const off = owner.kind !== "worktree";
    if (card.type !== "story" || picked.has(card.id) || isMerged(card) || (off && !detached)) return [];
    return scan.away.has(card.id) ? [] : [{ id: card.id, history: card.history.length, off }];
  });
  const away = [...scan.away.keys()].map((id) => ({ id, history: 0, off: true }));
  const deleted = [...scan.deleted].filter((id) => !scan.away.has(id)).map((id) => ({ id, history: 0, off: false }));
  return { own: config.autoMerge, stories, others: [...others, ...away, ...deleted] };
}

/**
 * The stories of `last`, as last picked, that `ready` doesn't pick only because their folder is missing, or something is
 * unfinished in it. While that takes the folder off the story's branch the card can't be read (`off`). Just before that
 * git puts the card's changes aside, so for a moment it is as it was committed, with less history than it had. One whose
 * folder has lost its card, as while the folder is deleted file by file, is only remembered (BUG-120).
 */
export function stillKnown(ready: Ready, last: ReadonlyMap<string, Candidate>): Candidate[] {
  return ready.others.flatMap(({ id, history, off }): Candidate[] => {
    const story = last.get(id);
    if (!story || (!off && history >= story.history)) return [];
    const { off: _, ...known } = story;
    return [off ? { ...known, off } : known];
  });
}
