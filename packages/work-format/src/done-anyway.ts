/**
 * "Mark done anyway" (BUG-133, ADR 0076): the user's way to finish a story they accepted whose work is in its feature,
 * but that can't become Verified, as its checks failed or can't run any more. It becomes Done without ever reading as
 * Verified: its history keeps who decided it and why it wasn't. Pure rules over the card; what the checks said is read by
 * the server. `checkTransition` still refuses Done without Verified, so this is no way for an agent.
 */
import { ACCEPT_MESSAGES } from "./acceptance.ts";
import type { CardView } from "./card-view-types.ts";
import type { CardChecks, ChecksWhere } from "./checks-types.ts";
import { stageCategory } from "./config.ts";
import { checkedEvent, evidenceState, UNVERIFIED, VERIFIED } from "./evidence.ts";
import { GAP_COPY, saysNotVerified, type EvidenceGap, type VerifiedFacts } from "./evidence-ladder.ts";
import { appendHistory, isMerged, setStatus } from "./history.ts";
import type { PrChecks } from "./prs-types.ts";
import { doneStage, stageCeiling } from "./review-stages.ts";
import type { Card, ProjectConfig } from "./types.ts";
import { stageTone } from "./work-tones.ts";

export const MARK_DONE_MESSAGES = {
  gone: ACCEPT_MESSAGES.gone,
  readOnly: ACCEPT_MESSAGES.readOnly,
  notStory: ACCEPT_MESSAGES.notStory,
  notWaiting: ACCEPT_MESSAGES.notWaiting,
  notAccepted: (id: string) => `${id} isn't accepted yet.`,
  notMerged: (id: string) => `${id} isn't merged yet.`,
  verified: (id: string) => `${id} is verified, so it doesn't need this.`,
  running: (id: string) => `The checks of ${id} are still running. It becomes Done by itself if they pass.`,
  unread: (id: string) => `Couldn't read the checks of ${id} from GitHub. Try again.`,
  notOver: (id: string) => `The checks of ${id} can still pass. Run them again on its card first.`,
  unknown: (id: string) => `Couldn't tell where the checks of ${id} run. Try again.`,
  moved: (id: string) => `The branch of ${id} changed meanwhile. Try again.`,
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was marked done.`,
  noCard: (id: string, branch: string) => `${id}'s card isn't on ${branch}, so it wasn't marked done.`,
  undone: "It wasn't marked done.",
  /** The card where the feature's branch is checked out has changes not in the branch: writing would lose them. */
  edited: (id: string) =>
    `${id}'s card has changes that aren't committed yet where its feature's branch is open, so it wasn't marked done. Commit or undo them, then try again.`,
  /** Done on the feature's branch, but not on the card in the folder that outlived the merge; before why (BUG-136). */
  savedInFeature: (id: string) =>
    `${id} is marked done in its feature, but not in its own folder yet. Mark it done again to finish.`,
  closing: (id: string) => `Featra is closing, so ${id} wasn't marked done.`,
} as const;

/** Why a story isn't Verified, as its card says it and its history keeps it. */
export const UNVERIFIED_WHY = {
  prFailed: "the PR's checks failed",
  noneRan: "no checks have passed",
  failed: "the last checks failed",
  cantRun: "checks can't run any more",
  mergedNotPassed: "what was merged hasn't passed its checks",
} as const;

/** The message of the commit that marks `id` done, where its feature's branch isn't checked out. */
export const doneAnywayMessage = (id: string) => `${id}: marked done anyway`;

/** Why the user can't mark `card` done without Verified, or null when they can, once its checks are over. */
export function markDoneRefusal(card: Card | undefined, id: string, config: ProjectConfig): string | null {
  if (!card) return MARK_DONE_MESSAGES.gone;
  if (card.type !== "story") return MARK_DONE_MESSAGES.notStory(id);
  const { accepted, verified } = evidenceState(card);
  if (card.status !== stageCeiling(config) || doneStage(config) === null)
    return MARK_DONE_MESSAGES.notWaiting(id, card.status);
  if (!accepted) return MARK_DONE_MESSAGES.notAccepted(id);
  if (!isMerged(card)) return MARK_DONE_MESSAGES.notMerged(id);
  return verified ? MARK_DONE_MESSAGES.verified(id) : null;
}

/** `card` moved to Done by the user though it isn't Verified, and `why` it isn't, for good in its history. */
export function markedDoneAnyway(card: Card, config: ProjectConfig, why: string, at: string): Card {
  const done = doneStage(config);
  if (done === null) return card;
  const decided = appendHistory(card, { at, field: "done-anyway", from: null, to: why, by: "user" });
  return setStatus(decided, done, "user", at);
}

/** Why `card` wasn't Verified when the user marked it done; null when they didn't, or it is Verified or reopened since. */
export function doneAnywayWhy(card: Card, config: ProjectConfig): string | null {
  if (stageCategory(card.status, config) !== "done" || !isMerged(card) || evidenceState(card).verified) return null;
  const reopened = card.history.findLastIndex((e) => e.field === "reopened");
  return card.history.slice(reopened + 1).findLast((e) => e.field === "done-anyway")?.to ?? null;
}

/**
 * Whether `card`'s history has a last verdict of its checks that wasn't a pass. Where a Verified it had went, that may
 * be its Accept's knowledge that moved the branch, so this doesn't say the checks failed.
 */
export function checksFailedLast(card: Card): boolean {
  let verified = false;
  let failed = false;
  for (const { field, to } of card.history) {
    if (field !== "evidence") continue;
    if (to?.startsWith(checkedEvent(""))) failed = !verified;
    else if (to === VERIFIED) [verified, failed] = [true, false];
    else if (to === UNVERIFIED) verified = false;
  }
  return failed;
}

/**
 * What `card` itself tells of its Verified step, for its gaps and its steps. A story that waits to be marked done counts
 * as in review in any project, also where its stage is the only active one: its card has to say what it waits for.
 */
export function verifiedFacts(card: Card, config: ProjectConfig): VerifiedFacts {
  const { reported, verified, proven, accepted } = evidenceState(card);
  return {
    type: card.type,
    inReview: stageTone(card.status, config) === "review" || markDoneRefusal(card, card.id, config) === null,
    marks: { reported, verified, proven, accepted },
    doneAnyway: doneAnywayWhy(card, config),
  };
}

/** Whether `card` says it isn't Verified (`saysNotVerified`), so its steps show Verified empty, on it and its row. */
export const unverifiedStory = (card: Card, config: ProjectConfig): boolean =>
  saysNotVerified(verifiedFacts(card, config));

/** What is known of the checks of a story that is merged and not Verified. */
export interface ChecksOver {
  /** Where its checks run; null while Featra can't tell. */
  where: ChecksWhere | null;
  /** Whether its card names a PR. */
  hasPr: boolean;
  /** CI's verdict on its PR as read from GitHub; null or left out while it isn't read. */
  verdict?: PrChecks | null;
  /** Its checks on this computer, as this Featra ran them. */
  checks?: CardChecks;
  /** Its folder is still there, so checks on this computer can run again. */
  folder: boolean;
  /** The card says that they failed the last time (`checksFailedLast`). */
  failedLast: boolean;
  /** The card says that they passed only on another commit than the merged one (`mergedWithoutPass`). */
  otherPassed?: boolean;
}

/** Why the story isn't Verified, once its checks are over for good or failed; null while they may still pass by themselves. */
export function whyUnverified(over: ChecksOver): string | null {
  const { where, hasPr, verdict, checks, folder, failedLast, otherPassed } = over;
  if (where === "ci") {
    if (!hasPr || verdict === "none") return UNVERIFIED_WHY.noneRan;
    return verdict === "failing" ? UNVERIFIED_WHY.prFailed : null;
  }
  if (where === null || checks?.running) return null;
  if (folder) {
    if (checks?.last?.passed === false) return UNVERIFIED_WHY.failed;
    return checks?.uncounted ? UNVERIFIED_WHY.mergedNotPassed : null;
  }
  if (failedLast || checks?.last?.passed === false) return UNVERIFIED_WHY.failed;
  return otherPassed ? UNVERIFIED_WHY.mergedNotPassed : UNVERIFIED_WHY.cantRun;
}

/** `view` with Mark done anyway offered beside `why` its story isn't Verified, in the place of what else its gap said. */
export function offerMarkDone(view: CardView, why: string): CardView {
  const offer: EvidenceGap = { step: "verified", text: GAP_COPY.checksIdle(why), action: "mark-done" };
  return { ...view, gaps: view.gaps.map((g) => (g.step === "verified" ? offer : g)) };
}
