/**
 * Accepting a story or sending it back (STORY-23): pure rules over the card. A story waits in Acceptance for the user:
 * the last stage before the first done one, by position, so a project may rename its stages. Accept records the user's
 * sign-off and, when the evidence allows, moves the story to Done; Send back returns it to the first active stage with
 * the user's reason, which can also become a new acceptance criterion. Accepted is a fact in the
 * card's history (`accepted`), never a stage, so a story accepted before its CI has passed stays in Acceptance until
 * Verified arrives, and `settleDone` is what moves it then. A bug waits for Accept the same way (STORY-98); it has no
 * session of its own, so it has no Send back.
 */
import { recorded } from "./card-edit.ts";
import { stageCeiling } from "./card-report.ts";
import { designReviewState } from "./design-review.ts";
import { checkTransition, evidenceState, UNVERIFIED } from "./evidence.ts";
import { appendHistory, isMerged, recordAcceptance, recordSentBack, SEND_BACK_REFUSALS, setStatus } from "./history.ts";
import { mergedNext } from "./merged-review.ts";
import { sameLocation } from "./ownership.ts";
import type { OwnedCard } from "./owner-copies.ts";
import { doneStage, movedPastReview } from "./review-stages.ts";
import { resumedStory } from "./story-stop.ts";
import type { Card, ProjectConfig } from "./types.ts";

export { doneStage } from "./review-stages.ts";

export const ACCEPT_MESSAGES = {
  ...SEND_BACK_REFUSALS,
  notStory: (id: string) => `${id} isn't a story.`,
  notWaiting: (id: string, status: string) => `${id} is ${status}, not waiting for acceptance.`,
  accepted: (id: string) => `${id} is already accepted.`,
  /** No Send back once merged: the story's work is in its feature already (BUG-135, BUG-136). */
  merged: (id: string) =>
    `${id} is already merged, so it can't be sent back. If something is still wrong, file a bug for it.`,
  noSession: (id: string) => `The session of ${id} is gone.`,
  /** Accept committed the knowledge changes, and then couldn't write the card; before why (BUG-115). */
  knowledgeSaved: (id: string) => `${id}'s knowledge changes are saved, but it isn't accepted yet.`,
  /** The Accept is on the feature's branch, but not on the card in the folder that outlived the merge; before why (BUG-136). */
  savedInFeature: (id: string) =>
    `Your Accept of ${id} is saved in its feature, but not in its own folder yet. Accept it again to finish.`,
} as const;

/** The first stage in the active category: where a story sent back returns to. */
export const activeStage = (config: ProjectConfig): string | null =>
  config.stages.find((s) => s.category === "active")?.name ?? null;

/** Whether a card is accepted at all: a story, and a bug (STORY-98). */
const isAcceptable = (card: Card) => card.type === "story" || card.type === "bug";

/** Whether Accept applies: a story or bug in the acceptance stage that the user hasn't accepted (Send back: a story). */
export function awaitingAcceptance(card: Card, config: ProjectConfig): boolean {
  return isAcceptable(card) && card.status === stageCeiling(config) && !evidenceState(card).accepted;
}

/**
 * Whether `owned` is a bug its feature's branch owns, whose Accept is committed onto that branch (STORY-98): the Dev
 * Lead hands in for a bug only while no checkout has the branch, so the user accepts it from anywhere, not only where
 * the branch is checked out. So is a story merged on GitHub before the user accepted it, whose folder is gone (BUG-135).
 */
export const acceptsOnBranch = (owned: OwnedCard): boolean =>
  (owned.card.type === "bug" || (owned.card.type === "story" && isMerged(owned.card))) &&
  owned.owner.kind === "feature" &&
  !owned.ownerUnread &&
  sameLocation(owned.shownFrom, owned.owner);

/** Why Accept can't be used on `card`, or null when it can. */
export function acceptanceRefusal(card: Card | undefined, id: string, config: ProjectConfig): string | null {
  if (!card) return ACCEPT_MESSAGES.gone;
  if (!isAcceptable(card)) return ACCEPT_MESSAGES.notStory(id);
  if (evidenceState(card).accepted) return ACCEPT_MESSAGES.accepted(id);
  if (!awaitingAcceptance(card, config)) return ACCEPT_MESSAGES.notWaiting(id, card.status);
  return null;
}

/**
 * Whether `card` is a story the user accepted that waits in Acceptance having lost its Verified since that Accept
 * (STORY-98): its knowledge commit withdrew it, or its checks failed since, so Merge refuses it and Send back, which
 * clears the Accept, is the way out. One accepted while its checks hadn't passed (never, or not since a push) just waits
 * for them, and keeps Send back refused (STORY-23): only a withdrawal recorded after the latest Accept counts.
 */
export function acceptedUnverified(card: Card, config: ProjectConfig): boolean {
  const ev = evidenceState(card);
  const since = card.history.findLastIndex((e) => e.field === "accepted" && e.to === "accepted");
  const lost = card.history.slice(since + 1).some((e) => e.field === "evidence" && e.to === UNVERIFIED);
  return card.type === "story" && card.status === stageCeiling(config) && ev.accepted && !ev.verified && lost;
}

/**
 * Why Send back can't be used on card, or null when it can: as for Accept, and also while it waits in review for its
 * design review (STORY-73), so the user can send it back when the Dev Lead that reviews it is gone, and once accepted
 * while it isn't Verified (STORY-98). Never once it is merged: what is still wrong then is a bug (BUG-136).
 */
export function sendBackRefusal(card: Card | undefined, id: string, config: ProjectConfig): string | null {
  if (card && card.type !== "story") return ACCEPT_MESSAGES.notStory(id);
  if (card && isMerged(card)) return ACCEPT_MESSAGES.merged(id);
  if (card && acceptedUnverified(card, config)) return null;
  const review = card ? designReviewState(card, config) : null;
  return review !== null && review.status !== "cleared" ? null : acceptanceRefusal(card, id, config);
}

/**
 * The story moved to Done by `by` when it is waiting in Acceptance, the user has accepted it and nothing else is
 * missing (Verified, for a story with a PR; a Researcher story needs Accept only). Otherwise the card as it was.
 * Whatever writes Verified later calls this too, so an accepted story moves the moment its CI passes. A bug in a
 * project that doesn't require Accept needs no Accept to move: nothing merges it, so Verified alone settles it
 * (STORY-100, ADR 0068), as a story merges then without one (ADR 0067).
 */
export function settleDone(card: Card, config: ProjectConfig, by: string, at: string): Card {
  const done = doneStage(config);
  if (done === null || !isAcceptable(card) || card.status !== stageCeiling(config)) return card;
  const needsAccept = card.type === "story" || config.requireAccept;
  if (needsAccept && !evidenceState(card).accepted) return card;
  return checkTransition(card, done, config).ok ? setStatus(card, done, by, at) : card;
}

/** The card with the user's Accept recorded (once) and, if it is ready, moved to Done. */
export function acceptedStory(card: Card, config: ProjectConfig, by: string, at: string): Card {
  return settleDone(recordAcceptance(card, true, by, at), config, by, at);
}

/**
 * Whether `owned` is a merged story waiting for the user to move it on, which is committed onto its feature's branch when
 * no checkout has that branch (BUG-136), as its Accept is.
 */
export const movesOnBranch = (owned: OwnedCard, config: ProjectConfig): boolean =>
  mergedNext(owned.card, config) !== null && acceptsOnBranch(owned);

/**
 * Merged `card` as the user's move from the stage `from` left it: Done at once when it was accepted before and lacks
 * nothing else. Moved back to Acceptance from Done, it stays there.
 */
export const settledMove = (card: Card, from: string, config: ProjectConfig, at: string): Card =>
  movedPastReview(from, config) ? card : settleDone(card, config, "user", at);

/**
 * Merged `card`, which its feature's branch has, as the user's move from `from` to `to` leaves it when an earlier try
 * reached that branch only (BUG-136): Done, when its checks passed since. Null when it hasn't moved there.
 */
export function movedAlready(card: Card, from: string, to: string, config: ProjectConfig, at: string): Card | null {
  if (card.status === from) return null;
  const now = settledMove(card, from, config, at);
  const there = now.status === to || (to === stageCeiling(config) && movedPastReview(now.status, config));
  return there ? now : null;
}

/** `card` with its design review cleared by the user, which moves it on to Acceptance. */
export function reviewCleared(card: Card, config: ProjectConfig, at: string): Card {
  const cleared = appendHistory(card, { at, field: "design-review", from: null, to: "cleared", by: "user" });
  const moved = setStatus(cleared, stageCeiling(config) ?? card.status, "user", at);
  return isMerged(card) ? settledMove(moved, card.status, config, at) : moved;
}

/** A reason as one line, which is how it reads as a criterion. */
export const reasonAsCriterion = (reason: string): string => reason.replace(/\s+/g, " ").trim();

/**
 * The card as sent back: the reason in its history, the story active again, a stopped mark cleared (the user is
 * directing the session), an Accept withdrawn (STORY-98), and with `addCriterion` the reason as a new, unchecked
 * acceptance criterion.
 */
export function sentBackStory(
  card: Card,
  config: ProjectConfig,
  reason: string,
  addCriterion: boolean,
  by: string,
  at: string,
): Card {
  const resumed = resumedStory(card, by, at);
  const open = evidenceState(resumed).accepted ? recordAcceptance(resumed, false, by, at) : resumed;
  const back = recordSentBack(open, reason, by, at);
  const next = setStatus(back, activeStage(config) ?? card.status, by, at);
  if (!addCriterion) return next;
  const acs = [...next.acs, { text: reasonAsCriterion(reason), done: false, test: null }];
  return recorded(next, { ...next, acs }, "ac", by, at);
}
