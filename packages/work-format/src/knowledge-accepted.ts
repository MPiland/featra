/**
 * Accepting a story or bug whose hand-in waited for review (STORY-98, ADR 0067): the card as the accept leaves it.
 * Apart from knowledge-review.ts, as the acceptance rules import the card edits, which import the card view's shapes.
 * Pure.
 */
import { acceptedStory } from "./acceptance.ts";
import { evidenceState, UNVERIFIED } from "./evidence.ts";
import { recordEvidence } from "./history.ts";
import { withHandIn, type StoredHandIn } from "./knowledge-card.ts";
import type { Card, ProjectConfig } from "./types.ts";
/**
 * The card accepted by the user, with its hand-in as the accept left it (STORY-98). When the knowledge commit moved a
 * story's own branch (`moved`), its Verified was for the commit before, so it is withdrawn: the story waits in
 * Acceptance, accepted, until its checks pass on the new commit, as any story accepted before its CI has.
 */
export function acceptedWithKnowledge(
  card: Card,
  config: ProjectConfig,
  stored: StoredHandIn | null,
  moved: boolean,
  at: string,
): Card {
  const kept = stored ? withHandIn(card, stored) : card;
  const checked = moved && evidenceState(kept).verified ? recordEvidence(kept, UNVERIFIED, "system", at) : kept;
  return acceptedStory(checked, config, "user", at);
}
