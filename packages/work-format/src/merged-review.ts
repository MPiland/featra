/**
 * How a merged story moves on (BUG-136, the user's decision of 2026-12-30). One merged while it was still In Review, on
 * GitHub or by Featra, is moved on to Acceptance by the user only, on its card. Whatever stage a merged story is in, it
 * reaches Acceptance or Done only once its design review is cleared. Apart from acceptance.ts, which has the moves, so
 * card-edit.ts can use it without a cycle.
 */
import { openDesignReview } from "./design-review.ts";
import { checkTransition, evidenceState } from "./evidence.ts";
import { isMerged } from "./history.ts";
import type { MergedNext } from "./merge-copy.ts";
import { doneStage, inReview, movedPastReview, reviewStage, stageCeiling } from "./review-stages.ts";
import type { Card, ProjectConfig } from "./types.ts";

const isMergedStory = (card: Card) => card.type === "story" && isMerged(card);

/**
 * What the user does next with `card`, or null when it isn't a merged story that waits for them to move it: one in the
 * review stage, where Acceptance is a stage of its own, or one in Acceptance that lacks nothing for Done. Accept and the
 * checks move that one themselves, so it is there only when a save was cut short, or when the user moved it back.
 */
export function mergedNext(card: Card, config: ProjectConfig): MergedNext | null {
  const stage = stageCeiling(config);
  if (stage === null || !isMergedStory(card)) return null;
  if (card.status === stage) {
    const done = doneStage(config);
    const ready = done !== null && evidenceState(card).accepted && checkTransition(card, done, config).ok;
    return ready ? { do: "move", stage: done } : null;
  }
  if (card.status !== reviewStage(config)) return null;
  return { do: openDesignReview(card, config) ? "clear" : "move", stage };
}

/** Whether moving `card` to `to` takes a merged story on to Acceptance or Done. */
export const movesMergedOn = (card: Card, to: string, config: ProjectConfig): boolean =>
  isMergedStory(card) && to !== card.status && movedPastReview(to, config);

/**
 * Why the user can't move `card` to `to` yet, or null: a merged story's design review is cleared before it reaches
 * Acceptance or Done. One in either already has it behind it.
 */
export function mergedMoveRefusal(card: Card, to: string, config: ProjectConfig): string | null {
  if (!movesMergedOn(card, to, config) || movedPastReview(card.status, config)) return null;
  if (!openDesignReview(card, config)) return null;
  const back = inReview(card.status, config) ? "" : `move it to ${reviewStage(config)} and `;
  return `${back}clear ${card.id}'s design review first`;
}
