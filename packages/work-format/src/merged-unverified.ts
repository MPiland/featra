/**
 * A story merged with a pass of another commit than the one that was merged (BUG-152, ADR 0076): its feature gets the
 * card without that Verified, so it isn't Done for work that hasn't passed. The user's Accept stays, and a later pass of
 * what was merged makes it Done. Pure rules over the card.
 */
import { checkTransition, checkedEvent, UNVERIFIED, VERIFIED } from "./evidence.ts";
import { recordEvidence, setStatus } from "./history.ts";
import { stageCeiling } from "./review-stages.ts";
import type { Card, ProjectConfig } from "./types.ts";

/** `card`, which merges at `at`, without the Verified it has: back from Done to Acceptance when Done needs that. */
export function withoutPass(card: Card, config: ProjectConfig, by: string, at: string): Card {
  const next = recordEvidence(card, UNVERIFIED, by, at);
  if (checkTransition(next, next.status, config).ok) return next;
  return setStatus(next, stageCeiling(config) ?? next.status, by, at);
}

/** Whether `card` lost its Verified so as it was merged, and its checks said nothing since. */
export function mergedWithoutPass(card: Card): boolean {
  const last = card.history.findLastIndex(
    ({ field, to }) =>
      field === "evidence" && (to === VERIFIED || to === UNVERIFIED || !!to?.startsWith(checkedEvent(""))),
  );
  const lost = card.history[last];
  return lost?.to === UNVERIFIED && card.history.slice(last).some((e) => e.field === "merged" && e.at === lost.at);
}
