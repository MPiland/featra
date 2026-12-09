/**
 * The Dev Lead's `route_feedback` (STORY-95, ADR 0064): where a piece of the run's feedback went, a draft card or the
 * roadmap. The feature may have merged by then (its last Pass merges it on its own), so the card is written where it is
 * owned: on the feature's branch while it is in progress, else in the base's copy, as any card edit is written there.
 */
import {
  FEEDBACK_MESSAGES,
  ROADMAP,
  serializeCard,
  UAT_MESSAGES,
  uatStatusOf,
  withFeedbackRouted,
  type Card,
  type RouteFeedbackInput,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import type { ChatManager } from "./chat-manager.ts";
import { mustLead } from "./feature-lead.ts";
import { commitFeature, lookAt, type FeatureLook } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

type Found = Pick<FeatureLook, "card" | "scan">;

const isDraft = (card: Card | undefined, cards: readonly Card[]): boolean =>
  card?.status === "draft" || cards.find((c) => c.id === card?.parent)?.status === "draft";

/** Feature `found` with `input`'s feedback routed, by the chat `lead`; or why not. */
export function feedbackRouted(
  chats: Pick<ChatManager, "list">,
  dir: string,
  found: Found,
  input: RouteFeedbackInput,
  lead: string,
): Card | string {
  mustLead(chats, dir, found, lead);
  const cards = found.scan.resolution.cards.map((c) => c.card);
  const to = cards.find((c) => c.id === input.to);
  if (input.to !== ROADMAP && !isDraft(to, cards)) return FEEDBACK_MESSAGES.notDraft(input.to);
  return withFeedbackRouted(found.card, input.feedback, input.to);
}

/** Writes `edit` of feature `id` in `scan` where it is owned; refused with what `edit` answers instead. In the lane. */
export async function writeFeedbackChange(
  git: MergeGit,
  scan: Scan | null,
  id: string,
  edit: (found: Found) => Card | string,
  message: string,
): Promise<void> {
  const found = await lookAt(git, scan, id);
  if (found && uatStatusOf(found.card)) {
    const next = edit(found);
    if (typeof next === "string") throw new ApiError(next);
    return commitFeature(git, found, serializeCard(next), `${id}: ${message}`);
  }
  const owned = ownedIn(scan, id);
  const card = owned?.owned.card;
  if (!scan || !owned?.root || card?.type !== "feature" || !uatStatusOf(card)) {
    throw new ApiError(UAT_MESSAGES.notWaiting(id));
  }
  const next = edit({ card, scan });
  if (typeof next === "string") throw new ApiError(next);
  await writeAtomic(fileIn(owned.root, owned.owned.path), serializeCard(next));
}
