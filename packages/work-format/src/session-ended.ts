/**
 * Whether a story's session is over (STORY-12, STORY-58, STORY-101): the one rule for every message to it, so what the
 * user writes, what the Dev Lead sends and what the Changes pane offers agree. Merged or cancelled, its folder goes
 * and no turn can run in it; a stage, a stop or a busy agent never ends it.
 */
import { isMerged } from "./history.ts";
import { CANCELLED, type Card } from "./types.ts";

export const SESSION_ENDED = {
  merged: (id: string) => `${id} is merged. Its session is history now.`,
  cancelled: (id: string) => `${id} is cancelled. Its session is history now.`,
} as const;

/** Why story `id`'s session takes no message any more, or null when it does. */
export function sessionEnded(
  id: string,
  { merged, cancelled }: { merged: boolean; cancelled: boolean },
): string | null {
  if (merged) return SESSION_ENDED.merged(id);
  return cancelled ? SESSION_ENDED.cancelled(id) : null;
}

/** The same, as the story's card says it. */
export const cardSessionEnded = (card: Card): string | null =>
  sessionEnded(card.id, { merged: isMerged(card), cancelled: card.status === CANCELLED });
