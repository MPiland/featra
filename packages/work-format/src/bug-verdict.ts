/**
 * Whose a bug's verdict is (STORY-100, ADR 0068). Where checks run in CI, a bug is checked on this computer until a PR
 * includes its own commit and CI has reported on that code; CI's verdict then replaces this computer's. So the card
 * keeps which it holds: a `ci:<commit>` evidence event after the `checked:<commit>` it is for says the verdict is CI's,
 * and a later `checked:` (even for the same commit) says it is this computer's again. Kept on the card, not in memory,
 * so a restart knows a verdict still waiting on CI.
 */
import { stageCategory } from "./config.ts";
import { evidenceState } from "./evidence.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";

const CI = "ci:";
const CHECKED = "checked:";

/** The evidence event saying the verdict for `commit` is CI's. */
export const ciEvent = (commit: string) => `${CI}${commit}`;

/** Whether the latest verdict on `card` is CI's: a `ci:` event for its checked commit, with no `checked:` since. */
export function ciVerdict(card: Pick<Card, "history">): boolean {
  let head: string | null = null;
  let ci = false;
  for (const e of card.history) {
    if (e.field !== "evidence" || !e.to) continue;
    if (e.to.startsWith(CHECKED)) {
      head = e.to.slice(CHECKED.length) || null;
      ci = false;
    } else if (e.to.startsWith(CI)) ci = head !== null && e.to.slice(CI.length) === head;
  }
  return ci;
}

/**
 * Whether bug `card` is Done on a verdict CI is still to give or change for its commit: this computer's, which CI's
 * replaces, or CI's failure, which a re-run on GitHub may turn. Done stands whatever CI says (the user accepted it, or
 * acceptance is off); a CI failure shows on the card as a gap.
 */
export function doneWaitsOnCi(card: Card, config: ProjectConfig): boolean {
  if (card.type !== "bug" || card.status === CANCELLED || stageCategory(card.status, config) !== "done") return false;
  const ev = evidenceState(card);
  return ev.checkedHead !== null && (!ciVerdict(card) || !ev.verified);
}

/** Whether bug `card` is Done though CI then failed its commit: the card's Verified gap says so. */
export const doneButCiFailed = (card: Card, config: ProjectConfig): boolean =>
  card.type === "bug" &&
  stageCategory(card.status, config) === "done" &&
  card.status !== CANCELLED &&
  ciVerdict(card) &&
  !evidenceState(card).verified;
