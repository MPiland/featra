/**
 * Accepting a story or bug whose hand-in waited for review (STORY-98, ADR 0067): the card as the accept leaves it.
 * Apart from knowledge-review.ts, as the acceptance rules import the card edits, which import the card view's shapes.
 * Pure.
 */
import { acceptedStory } from "./acceptance.ts";
import { evidenceState, UNVERIFIED } from "./evidence.ts";
import { recordAcceptance, recordEvidence } from "./history.ts";
import { withHandIn, type StoredHandIn } from "./knowledge-card.ts";
import { reviewWaits } from "./knowledge-review.ts";
import type { Card, ProjectConfig } from "./types.ts";

/** Where a story's branch is now, read from git as the Accept writes: its tip, and the commit its PR was pushed at. */
export interface BranchAt {
  /** The branch's tip; null when unknown. */
  tip: string | null;
  /** The commit its upstream (the PR's branch) was last pushed at, or with none its PR's head as last read; null when unknown. */
  pushed: string | null;
}

/**
 * Whether `card`'s Verified is for a commit its branch has moved past (STORY-98). Local checks record the commit they
 * ran on; a CI verdict is for what was pushed. Decided from the branch as it is, not from whether this Accept made the
 * commit, so an Accept retried after its card write failed still sees the move. False when it isn't Verified or
 * nothing is known of its commit.
 */
export function verifiedBehind(card: Card, { tip, pushed }: BranchAt): boolean {
  const { verified, checkedHead } = evidenceState(card);
  if (!verified || tip === null) return false;
  if (checkedHead !== null) return checkedHead !== tip;
  return pushed !== null && pushed !== tip;
}

/**
 * The card with a new hand-in kept on it (STORY-98, ADR 0067). One that leaves changes waiting for review withdraws an
 * Accept already given, by the system, so the review and Accept are offered again and Merge waits for them.
 */
export function handedIn(card: Card, handIn: StoredHandIn, at: string): Card {
  const next = withHandIn(card, handIn);
  return evidenceState(next).accepted && reviewWaits(next) ? recordAcceptance(next, false, "system", at) : next;
}

/**
 * The card accepted by the user, with its hand-in as the accept left it (STORY-98). When its Verified is for a commit
 * before its branch's tip (`behind`: the knowledge commit moved a story's own branch), it is withdrawn: the story
 * waits in Acceptance, accepted, until its checks pass on the new commit, as any story accepted before its CI has.
 */
export function acceptedWithKnowledge(
  card: Card,
  config: ProjectConfig,
  stored: StoredHandIn | null,
  behind: boolean,
  at: string,
): Card {
  const kept = stored ? withHandIn(card, stored) : card;
  if (!behind || !evidenceState(kept).verified) return acceptedStory(kept, config, "user", at);
  // The withdrawal follows the Accept, so Send back reads it as Verified lost after accepting (acceptedUnverified).
  return recordEvidence(recordAcceptance(kept, true, "user", at), UNVERIFIED, "system", at);
}
