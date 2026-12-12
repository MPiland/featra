/**
 * Whose a bug's verdict is (STORY-100, ADR 0068). Where checks run in CI, a bug is checked on this computer until a PR
 * includes its own commit and CI has reported on that code; CI's verdict then replaces this computer's. So the card
 * keeps which it holds: a `ci:<commit>` evidence event after the `checked:<commit>` it is for says the verdict is CI's,
 * and a later `checked:` (even for the same commit) says it is this computer's again. Kept on the card, not in memory,
 * so a restart knows a verdict still waiting on CI.
 *
 * A bug Done on this computer's verdict that CI then fails is reopened (the user's decision, PR #140 re-review): back
 * to Acceptance, its Accept withdrawn, by the system with a reason.
 */
import { stageCategory } from "./config.ts";
import { evidenceState } from "./evidence.ts";
import { appendHistory, recordAcceptance, setStatus } from "./history.ts";
import { stageCeiling } from "./review-stages.ts";
import type { CheckOutcome } from "./checks.ts";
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

/** Whether `card` is a bug in a done stage (not cancelled). */
export const isDoneBug = (card: Card, config: ProjectConfig): boolean =>
  card.type === "bug" && card.status !== CANCELLED && stageCategory(card.status, config) === "done";

/**
 * Whether bug `card` is Done on this computer's verdict, which CI's for that commit is still to replace: until CI gives
 * a finished verdict on that code (a pass settles it, a failure reopens it). Whether its feature can still wait on it
 * is the caller's to know.
 */
export const doneWaitsOnCi = (card: Card, config: ProjectConfig): boolean =>
  isDoneBug(card, config) && evidenceState(card).checkedHead !== null && !ciVerdict(card);
/** Why a Done bug is reopened when CI fails the commit it was done on: the `reopened` event's reason. */
export const CI_REOPENED = "CI failed after it was done.";

/** Whether `outcome`, read for bug `card`, reopens it: CI failed it while it is Done. */
export const reopensBug = (card: Card, config: ProjectConfig, outcome: CheckOutcome): boolean =>
  isDoneBug(card, config) && outcome.source === "ci" && outcome.passed === false;

/**
 * Bug `card` reopened by CI's failure: a `reopened` event with the reason, its Accept withdrawn, and back in the last
 * stage before Done (Acceptance), where its failed checks show as any bug's in review do.
 */
export function reopenedBug(card: Card, config: ProjectConfig, by: string, at: string): Card {
  const back = stageCeiling(config);
  if (back === null) return card;
  let next = appendHistory(card, { at, field: "reopened", from: card.status, to: CI_REOPENED, by });
  if (evidenceState(next).accepted) next = recordAcceptance(next, false, by, at);
  return setStatus(next, back, by, at);
}
