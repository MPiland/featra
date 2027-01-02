/**
 * The finished features a project's scan has (STORY-14, STORY-70): accepted, or ones Approve could take. Their facts
 * are read again when what makes them worth reading changes.
 */
import { acceptedFeature, finishedFeature, type FeatureMergeFacts } from "@featra/work-format";
import { locationKey } from "./collect.ts";
import { countedCards } from "./counted-cards.ts";
import { acceptRefusal } from "./feature-accept.ts";
import type { ByHand } from "./feature-by-hand.ts";
import type { Landing } from "./feature-landing.ts";
import type { FeatureLook } from "./feature-look.ts";
import type { Scan } from "./work-scan.ts";

/** A finished feature as the scan has it: what makes its facts worth reading again when it changes. */
export interface Seen {
  id: string;
  accepted: boolean;
  pr: string | null;
  head: string | null;
}

/** The finished features in `scan`, and the commit the base is at. */
export function seenOf(scan: Scan | null): { minutes: number; base: string | null; features: Seen[] } {
  if (!scan) return { minutes: 2, base: null, features: [] };
  const { heads, state, config } = scan.collected;
  const cards = countedCards(scan);
  const features = cards.flatMap((card) => {
    const branch = state.features[card.id]?.branch;
    if (!branch || !finishedFeature(card, cards, config)) return [];
    const head = heads.get(locationKey({ kind: "feature", branch })) ?? null;
    return [{ id: card.id, accepted: acceptedFeature(card), pr: card.pr, head }];
  });
  return { minutes: config.prRefreshMinutes, base: heads.get(locationKey({ kind: "main" })) ?? null, features };
}

/** Why feature `look` can't open its PR or run its checks: it isn't finished. Null when it is. */
export const unfinished = (look: FeatureLook): string | null =>
  acceptedFeature(look.card) ? null : acceptRefusal(look.scan, look.card.id);

/**
 * Facts of a feature whose PR alone decides: landed, so the click finishes it; or it waits, as its PR was merged without
 * this computer's latest commits, was merged into another branch, or goes into one (BUG-113), or the base reverted it
 * (BUG-124), which Create PR can bring back while GitHub is usable (`create`).
 */
export const landingFacts = (
  look: FeatureLook,
  at: Extract<Landing, { pr: "landed" | "merged" | "elsewhere" | "retargeted" | "reverted" }>,
  create = true,
): FeatureMergeFacts => ({
  base: look.base,
  branch: look.branch,
  behind: false,
  conflicts: false,
  pr: at.pr,
  ...("into" in at ? { prInto: at.into } : {}),
  ...(at.pr === "reverted"
    ? { revert: { seems: at.seems, create: create && !at.unsure, ...(at.undone ? { undone: true } : {}) } }
    : {}),
  remoteAhead: false,
  baseBusy: false,
  checks: at.pr === "landed" ? "passed" : "pending",
});

/** Facts of a feature whose base got its branch by hand (BUG-139): the click only marks it Done, once nothing it waits on is left. */
export const byHandFacts = (look: FeatureLook, { waits, onRemote }: ByHand): FeatureMergeFacts => ({
  ...landingFacts(look, { pr: "landed" }),
  byHand: true,
  ...(onRemote ? { onRemote } : {}),
  ...waits,
});
