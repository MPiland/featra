/**
 * How a merged story moves on (BUG-136, the user's decision of 2026-12-30). One merged before it reached Acceptance, on
 * GitHub or by Featra, is moved on by the user only, on its card. Whatever stage a merged story is in, it reaches
 * Acceptance or Done only once its design review is cleared, in the stage it is reviewed in (BUG-148). A bug, which
 * nothing merges, is moved on from review the same way where no checkout has its feature's branch (BUG-146). Apart from
 * acceptance.ts, which has the moves, so card-edit.ts can use it without a cycle.
 */
import { openDesignReview } from "./design-review.ts";
import { checkTransition, evidenceState } from "./evidence.ts";
import { isMerged } from "./history.ts";
import type { MergedNext } from "./merge-copy.ts";
import { doneStage, inReview, movedPastReview, reviewStage, stageCeiling } from "./review-stages.ts";
import type { Card, ProjectConfig } from "./types.ts";

const isMergedStory = (card: Card) => card.type === "story" && isMerged(card);

/**
 * The done stage when `card` lacks nothing for it, else null: Verified, and the user's Accept, which a story always needs
 * and a bug only when the project requires it (STORY-100, ADR 0068). A Researcher story needs Accept only.
 */
export function readyForDone(card: Card, config: ProjectConfig): string | null {
  const done = doneStage(config);
  const needsAccept = card.type === "story" || config.requireAccept;
  if (done === null || (needsAccept && !evidenceState(card).accepted)) return null;
  return checkTransition(card, done, config).ok ? done : null;
}

/**
 * What the user does next with `card`, or null when it isn't a merged story that waits for them to move it: one in a
 * stage before Acceptance, or one in Acceptance that lacks nothing for Done. Accept and the checks move that one
 * themselves, so it is there only when a save was cut short, or when the user moved it back.
 */
export function mergedNext(card: Card, config: ProjectConfig): MergedNext | null {
  const stage = stageCeiling(config);
  const review = reviewStage(config);
  if (stage === null || review === null || !isMergedStory(card)) return null;
  if (card.status === stage) {
    const done = readyForDone(card, config);
    return done === null ? null : { do: "move", stage: done };
  }
  const names = config.stages.map((s) => s.name);
  const at = names.indexOf(card.status);
  if (at < 0 || at > names.indexOf(stage)) return null;
  if (!openDesignReview(card, config)) return { do: "move", stage };
  return inReview(card.status, config) ? { do: "clear", stage } : { do: "review", stage: review };
}

/**
 * What the user does next with `card` where no checkout has the branch it is on: a merged story's `mergedNext`; and for a
 * bug its move from review to Acceptance, or from there to Done when it lacks nothing for that (BUG-146).
 */
export function nextMove(card: Card, config: ProjectConfig): MergedNext | null {
  if (card.type !== "bug") return mergedNext(card, config);
  const stage = stageCeiling(config);
  if (stage === null || !inReview(card.status, config)) return null;
  const to = card.status === stage ? readyForDone(card, config) : stage;
  return to === null ? null : { do: "move", stage: to, ...(config.requireAccept ? {} : { noAccept: true as const }) };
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
