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
  /** Its PR's head as last read; null when unknown, or when it has no PR. */
  pushed: string | null;
}

/**
 * Whether `card`'s Verified is for a commit its branch has moved past, or may have (STORY-98). A verdict records the
 * commit it is for. A CI verdict of an older version names none and is for what was pushed: with that unknown too, as
 * after a restart while GitHub can't be read, it may be for a commit the branch has left, so it counts as behind
 * (BUG-128). Decided from the branch as it is, not from whether this Accept made the commit, so an Accept retried after
 * its card write failed still sees the move. False when it isn't Verified, or nothing was pushed as it has no PR.
 */
export function verifiedBehind(card: Card, { tip, pushed }: BranchAt): boolean {
  const { verified, checkedHead } = evidenceState(card);
  if (!verified || tip === null) return false;
  if (checkedHead !== null) return checkedHead !== tip;
  return pushed === null ? card.pr !== null : pushed !== tip;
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
 * Where a story's Verified stood against its branch at Accept: `already` behind the tip before this Accept (its checks
 * were to run again), `moved` behind only by the commit this Accept made, or `no`.
 */
export type BehindAtAccept = "no" | "already" | "moved";

/**
 * The card accepted by the user, with its hand-in as the accept left it (STORY-98). When its Verified is for a commit
 * before its branch's tip (`behind`), it is withdrawn: the story waits in Acceptance, accepted, until its checks pass
 * on the new commit, as any story accepted before its CI has.
 */
export function acceptedWithKnowledge(
  card: Card,
  config: ProjectConfig,
  stored: StoredHandIn | null,
  behind: BehindAtAccept,
  at: string,
): Card {
  const kept = stored ? withHandIn(card, stored) : card;
  if (behind === "no" || !evidenceState(kept).verified) return acceptedStory(kept, config, "user", at);
  // Already behind: withdrawn before the Accept, so it was accepted while its checks re-run and Send back is refused.
  // Moved by this Accept: the withdrawal follows it, so Send back reads Verified lost after accepting.
  if (behind === "already") return acceptedStory(recordEvidence(kept, UNVERIFIED, "system", at), config, "user", at);
  return recordEvidence(recordAcceptance(kept, true, "user", at), UNVERIFIED, "system", at);
}
