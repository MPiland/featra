/**
 * A story's card as its owner has it in a scan: the card, where to write it, and the tone of its stage; and what it waits
 * for when that can't be read: its folder, or its file, when `card` is an older copy.
 */
import { ownerUnreadReason, stageTone } from "@featra/work-format";
import { CardUnread } from "./api-error.ts";
import { fileIn, ownedIn } from "./card-actions.ts";
import { waitFor } from "./owned-card.ts";
import type { Scan } from "./work-scan.ts";

export function storyCardIn(scan: Scan | null, id: string) {
  const found = ownedIn(scan, id);
  const card = found?.owned.card;
  return {
    card,
    wait: found?.owned.ownerUnread ? new CardUnread(ownerUnreadReason(id)) : card ? null : waitFor(scan, id),
    file: found?.root ? fileIn(found.root, found.owned.path) : null,
    tone: card && scan ? stageTone(card.status, scan.collected.config) : ("idle" as const),
  };
}
