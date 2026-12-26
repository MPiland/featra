/** What auto-merge (auto-merge.ts) reads of a project's scan: the stories that would merge on their own, and where they are. */
import { evidenceState, mergesOnItsOwn, notMergedOf, type NotMerged } from "@featra/work-format";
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
}

/** The stories of `scan` that merge on their own when the setting is on. */
export function readyOf(scan: Scan | null): Ready {
  if (!scan) return { own: false, stories: [] };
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
    return [
      { id: card.id, into, head, checked: evidenceState(card).checkedHead, tip, hasPr: card.pr !== null, refusal },
    ];
  });
  return { own: config.autoMerge, stories };
}
