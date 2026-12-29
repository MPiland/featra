/**
 * Whose a bug's verdict is (STORY-100, ADR 0068). Where checks run in CI, a bug is checked on this computer until a PR
 * includes its own commit and CI has reported on that code; CI's verdict then replaces this computer's. So the card
 * keeps which it holds: a `ci:<commit>` evidence event after the `checked:<commit>` it is for says the verdict is CI's,
 * and a later `checked:` (even for the same commit) says it is this computer's again. A `ci-later:<commit>` says CI
 * reported on a later commit only, so this computer's verdict stands for good. Kept on the card, not in memory, so a
 * restart knows a verdict still waiting on CI. A story's pass from CI is kept the same way (BUG-128), so an Accept
 * knows its commit while GitHub can't be read, and a merge on this computer still asks for a run here.
 *
 * A bug Done on this computer's verdict that CI then fails is reopened (the user's decision, PR #140 re-review): back
 * to Acceptance, its Accept withdrawn, by the system with a reason.
 */
import { stageCategory } from "./config.ts";
import { evidenceState } from "./evidence.ts";
import { appendHistory, recordAcceptance, recordEvidence, setStatus } from "./history.ts";
import { stageCeiling } from "./review-stages.ts";
import type { CheckOutcome } from "./checks.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";

const CI = "ci:";
const CI_LATER = "ci-later:";
const CHECKED = "checked:";

/** The evidence event saying the verdict for `commit` is CI's. */
export const ciEvent = (commit: string) => `${CI}${commit}`;

/**
 * The evidence event saying CI reported on a later commit than `commit` only, so this computer's verdict for `commit`
 * stands (PR #140 re-review): CI's verdict on that later commit is that commit's, never the bug's.
 */
export const ciLaterEvent = (commit: string) => `${CI_LATER}${commit}`;

/** What the latest verdict on `card` is, for its checked commit: CI's, this computer's settled by CI on a later one. */
function settledBy(card: Pick<Card, "history">): "ci" | "later" | null {
  let head: string | null = null;
  let by: "ci" | "later" | null = null;
  const at = (to: string, prefix: string) => head !== null && to.slice(prefix.length) === head;
  for (const e of card.history) {
    if (e.field !== "evidence" || !e.to) continue;
    if (e.to.startsWith(CHECKED)) {
      head = e.to.slice(CHECKED.length) || null;
      by = null;
    } else if (e.to.startsWith(CI)) by = at(e.to, CI) ? "ci" : null;
    else if (e.to.startsWith(CI_LATER) && at(e.to, CI_LATER)) by = "later";
  }
  return by;
}

/** Whether the latest verdict on `card` is CI's: a `ci:` event for its checked commit, with no `checked:` since. */
export const ciVerdict = (card: Pick<Card, "history">): boolean => settledBy(card) === "ci";

/**
 * Whether this computer's verdict on `card` stands for good: CI reported only on a later commit than its checked one
 * (a `ci-later:` event for it, with no `checked:` since), so CI will never speak for that commit (PR #140 re-review).
 */
export const ciLater = (card: Pick<Card, "history">): boolean => settledBy(card) === "later";

/**
 * Bug `card` with this computer's verdict for `commit` settled by CI on a later commit (`ciLaterEvent`); the same card
 * when `commit` isn't its checked one, or its verdict is settled already.
 */
export function settledByLaterCi(card: Card, commit: string | undefined, by: string, at: string): Card {
  if (!commit || evidenceState(card).checkedHead !== commit || settledBy(card) !== null) return card;
  return recordEvidence(card, ciLaterEvent(commit), by, at);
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
  isDoneBug(card, config) && evidenceState(card).checkedHead !== null && settledBy(card) === null;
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
