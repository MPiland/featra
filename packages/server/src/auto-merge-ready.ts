/** What auto-merge (auto-merge.ts) reads of a project's scan: the stories that would merge on their own, and where they are. */
import {
  evidenceState,
  isHeld,
  isMerged,
  mergeRefusal,
  mergesOnItsOwn,
  notMergedOf,
  type NotMerged,
} from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import { folderWithoutCard, stillBuilt } from "./feature-folder.ts";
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
  /** Its feature's branch has it as merged: all there is left is to settle it, whatever the setting (BUG-137). */
  landed?: true;
}

/** Whether `story`'s card says it didn't merge on its own where it is now: its commit, and for a conflict its feature's tip. */
export const refusedHere = ({ head, tip, refusal }: Candidate) =>
  head !== null && refusal?.head === head && (refusal.tip === undefined || refusal.tip === tip);

/**
 * What auto-merge follows of a project: the stories that could merge, and the setting in effect (the project's own
 * `autoMerge`, else the app default, as the scan's config carries it), which a change to re-checks them.
 */
export interface Ready {
  /** Whether the project could be read: else what was known of it stands (BUG-123). */
  read: boolean;
  own: boolean;
  stories: Candidate[];
  /**
   * The other stories that may only look as if they no longer could (BUG-100, `stillKnown`): not merged yet, and in a
   * folder on their branch, also one that has lost their card (BUG-120), or (`off`) in none while git has some folder
   * off its branch, which may be theirs, or in one that is missing (BUG-102). `held`: Merge would take it, and the user
   * holds it back from merging on its own (BUG-141).
   */
  others: { id: string; history: number; off: boolean; held?: true }[];
  /** The commits its branches are at, while one of `others` is off. */
  tips: string[];
}

/** The stories of `scan` that merge on their own when the setting is on. */
export function readyOf(scan: Scan | null): Ready {
  if (!scan) return { read: false, own: false, stories: [], others: [], tips: [] };
  const { config } = scan.collected;
  const cards = scan.resolution.cards;
  const stories = cards.flatMap(({ card }): Candidate[] => {
    if (card.type !== "story") return [];
    const found = ownedIn(scan, card.id);
    const into = featureBranchOf(scan, card);
    if (!found || !into) return [];
    const head = scan.collected.heads.get(locationKey(found.owned.owner)) ?? null;
    // A feature whose folder is missing (BUG-126) or emptied (BUG-142) is as its branch has it: its story is tried, and
    // says what it waits for.
    const away = folderWithoutCard(scan, into, card.parent);
    const built = away && stillBuilt(scan, away) ? { status: "active" as const } : undefined;
    const feature = away ? built : cards.find((c) => c.card.id === card.parent)?.card;
    if (!mergesOnItsOwn(found.owned, config, found.root !== null, true, { head, feature })) return [];
    const tip = scan.collected.git.branches.find((b) => b.name === into)?.head ?? null;
    const refusal = notMergedOf(card);
    const checked = evidenceState(card).checkedHead;
    const history = card.history.length;
    const landed = scan.collected.copies.some(
      ({ card: copy, location: at }) =>
        copy?.id === card.id && at.kind === "feature" && at.branch === into && isMerged(copy),
    );
    const story = { id: card.id, into, head, checked, tip, hasPr: card.pr !== null, refusal, history };
    return [landed ? { ...story, landed } : story];
  });
  const detached = scan.collected.git.trees.some((t) => t.branch === null);
  const picked = new Set(stories.map((c) => c.id));
  const others = cards.flatMap((owned) => {
    const { card, owner } = owned;
    const off = owner.kind !== "worktree";
    if (card.type !== "story" || picked.has(card.id) || isMerged(card) || (off && !detached)) return [];
    if (scan.away.has(card.id)) return [];
    const held = isHeld(card) && mergeRefusal(owned, card.id, config, true) === null;
    return [{ id: card.id, history: card.history.length, off, ...(held ? { held } : {}) }];
  });
  const away = [...scan.away.keys()].map((id) => ({ id, history: 0, off: true }));
  const lost = [...scan.lost].filter((id) => !scan.away.has(id)).map((id) => ({ id, history: 0, off: false }));
  const all = [...others, ...away, ...lost];
  const tips = all.some((o) => o.off) ? scan.collected.git.branches.map((b) => b.head) : [];
  return { read: true, own: config.autoMerge, stories, others: all, tips };
}

/**
 * The stories of `last`, as last picked, that `ready` doesn't pick only because their folder is missing, or something is
 * unfinished in it. While that takes the folder off the story's branch the card can't be read (`off`). Just before that
 * git puts the card's changes aside, so for a moment it is as it was committed, with less history than it had. One whose
 * folder has lost its card, as while the folder is deleted file by file, is only remembered (BUG-120). One that is off is
 * forgotten once no branch is at the commit it was ready at: its branch is gone, or moved on (BUG-123).
 */
export function stillKnown(ready: Ready, last: ReadonlyMap<string, Candidate>): Candidate[] {
  return ready.others.flatMap(({ id, history, off }): Candidate[] => {
    const story = last.get(id);
    if (!story || (!off && history >= story.history)) return [];
    if (off && !ready.tips.some((tip) => tip === story.head)) return [];
    const { off: _, ...known } = story;
    return [off ? { ...known, off } : known];
  });
}
