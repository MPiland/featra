/**
 * A card as the card pane shows it (ADR 0017): its text, evidence marks, each AC's proof, and the status and parent
 * moves the rules allow. Pure: built from the owner copies the server resolved.
 */
import {
  acceptedUnverified,
  acceptsOnBranch,
  awaitingAcceptance,
  movesOnBranch,
  sendBackRefusal,
} from "./acceptance.ts";
import { mergedNext, nextMove } from "./merged-review.ts";
import { unverifiedStory, verifiedFacts } from "./done-anyway.ts";
import { isMerged } from "./history.ts";
import { mergeRefusal } from "./merge.ts";
import { notMergedOf } from "./auto-merge.ts";
import { abandonRefusal } from "./abandon.ts";
import { parentChoices, statusChoices, type CardEditContext } from "./card-edit.ts";
import type { AcProof, CardView } from "./card-view-types.ts";
import type { CardChecks } from "./checks-types.ts";
import type { CardPr } from "./prs-types.ts";
import { draftedBy, needsReview } from "./card-draft-guard.ts";
import { notStartableReason } from "./card-start.ts";
import { evidenceState } from "./evidence.ts";
import { acStanding, evidenceGaps, evidenceLadder } from "./evidence-ladder.ts";
import { PR_STAGE_COPY, prBesideStage } from "./pr-stage.ts";
import { locationLabel, sameLocation } from "./ownership.ts";
import { provenRuns } from "./proof-run.ts";
import type { OwnedCard } from "./owner-copies.ts";
import { holdOf } from "./story-hold.ts";
import { CANCELLED, type Card } from "./types.ts";
import { uatOf } from "./uat.ts";
import { acceptKnowledge, handInOf } from "./knowledge-card.ts";
import { waitsForInbox } from "./knowledge-inbox.ts";
import { acceptReview } from "./knowledge-review.ts";

/**
 * Why the card can't be edited, or null when it can. Edits go to the owner's copy only (ADR 0002), on disk, so the
 * owner must have a copy and be checked out in a working tree.
 */
export function readOnlyReason(owned: OwnedCard, checkedOut: boolean, baseBranch: string): string | null {
  if (owned.ownerUnread) return `Its owner's copy, in ${locationLabel(owned.owner)}, can't be read.`;
  if (!sameLocation(owned.shownFrom, owned.owner)) return `Its owner, ${locationLabel(owned.owner)}, has no copy.`;
  if (checkedOut) return null;
  const branch = owned.owner.kind === "main" ? baseBranch : owned.owner.branch;
  return `Switch the project to ${branch} to edit it.`;
}

/** Each AC's proof: from its evidence, then the last local run (STORY-56) or CI's report (STORY-57) that didn't prove it. */
function proofOf(card: Card, provenAcs: readonly number[], checks?: CardChecks, prState?: CardPr) {
  const failed = new Set([...(checks?.failedAcs ?? []), ...(prState?.report?.failedAcs ?? [])]);
  const missing = new Set(prState?.report?.missingAcs ?? []);
  return (index: number): AcProof => {
    if (provenAcs.includes(index + 1)) return "passed";
    if (failed.has(index + 1)) return "failed";
    if (missing.has(index + 1)) return "missing";
    return card.acs[index]?.test ? "linked" : "none";
  };
}

/** A feature's stories in order, without the Cancelled ones. */
const storiesOf = (card: Card, cards: readonly Card[]) =>
  card.type !== "feature"
    ? []
    : cards
        .filter((c) => c.type === "story" && c.parent === card.id && c.status !== CANCELLED)
        .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id, undefined, { numeric: true }))
        .map((c) => ({ id: c.id, title: c.title, status: c.status }));

/**
 * The PR beside the story's stage (STORY-79): a stale state set right, or a note on why they differ. A feature's says
 * when it was merged into another branch than `base` (BUG-113), or `base` reverted it since (BUG-124).
 */
function prBeside(card: Card, prState: CardPr | undefined, base: string): CardPr | undefined {
  if (!prState) return prState;
  if (card.type === "feature" && card.status !== "done" && prState.elsewhere && prState.status) {
    const { elsewhere, status } = prState;
    const stageNote = PR_STAGE_COPY.featureElsewhere(elsewhere, base);
    return { ...prState, status: { ...status, elsewhere }, stageNote };
  }
  if (card.type === "feature" && card.status !== "done" && prState.reverted) {
    const { reverted, create, opening } = prState;
    return { ...prState, stageNote: PR_STAGE_COPY.featureReverted(base, reverted === "seems", create || opening) };
  }
  if (card.type !== "story") return prState;
  const stage = { merged: isMerged(card), cancelled: card.status === CANCELLED };
  const read = prState.status && { ...prState.status, elsewhere: prState.elsewhere };
  const { status, note } = prBesideStage(read, stage, prState.elsewhere);
  return { ...prState, status, ...(note ? { stageNote: note } : {}) };
}

/**
 * `view` of a card whose owner's copy can't be read (`ownerUnread`): only what it says, its checks, PR and UAT included.
 * Whatever it offered would write that copy, or act on what the copy shown may have wrong, so this is the one place that
 * leaves every offer out: it names what stays, so an offer added later isn't among it (BUG-157).
 */
const unreadView = (view: CardView): CardView => ({
  id: view.id,
  type: view.type,
  title: view.title,
  status: view.status,
  statusOptions: view.statusOptions.filter((o) => o.value === view.status),
  parent: view.parent,
  parentOptions: [],
  description: view.description,
  evidence: view.evidence,
  ladder: view.ladder,
  gaps: view.gaps.map((g) => ({ ...g, action: null })),
  acs: view.acs,
  tasks: view.tasks,
  notes: view.notes,
  pr: view.pr,
  stories: view.stories,
  owner: view.owner,
  readOnly: view.readOnly,
  unread: true,
  ...(view.merged ? { merged: true as const } : {}),
  ...(view.mergedInto === undefined ? {} : { mergedInto: view.mergedInto }),
  ...(view.notMerged === undefined ? {} : { notMerged: view.notMerged }),
  ...(view.checks ? { checks: view.checks } : {}),
  ...(view.prState ? { prState: { ...view.prState, create: false } } : {}),
  ...(view.held === undefined ? {} : { held: view.held }),
  ...(view.uat ? { uat: view.uat } : {}),
  ...(view.inboxWaits === undefined ? {} : { inboxWaits: view.inboxWaits }),
});

/**
 * The pane's view of `owned`; `checkedOut` says whether the owner's location has a working tree. `checks` is what the
 * server knows of the story's checks on this computer (STORY-56), which the card itself doesn't keep; `prState` what it
 * knows of the story's PR (STORY-11), or the feature's.
 */
export function buildCardView(
  owned: OwnedCard,
  checkedOut: boolean,
  ctx: CardEditContext,
  checks?: CardChecks,
  readPr?: CardPr,
): CardView {
  const { card } = owned;
  const ev = evidenceState(card);
  const prState = prBeside(card, readPr, ctx.config.baseBranch);
  const proof = proofOf(card, ev.provenAcs, checks, prState);
  const marks = { reported: ev.reported, verified: ev.verified, proven: ev.proven, accepted: ev.accepted };
  const proofs = card.acs.map((_, i) => proof(i));
  const awaiting = awaitingAcceptance(card, ctx.config);
  const runs = provenRuns(card);
  const draftChat = card.type === "feature" && needsReview(card) ? draftedBy(card) : null;
  const readOnly = readOnlyReason(owned, checkedOut, ctx.config.baseBranch);
  const canSendBack = readOnly === null && sendBackRefusal(card, card.id, ctx.config) === null;
  const onBranch = awaiting && readOnly !== null && acceptsOnBranch(owned);
  const moves = readOnly !== null && movesOnBranch(owned, ctx.config);
  // Said only where the user can do it: a card read-only for another reason just says that it is merged.
  const seeNext = moves ? nextMove : mergedNext;
  const next = readOnly === null || moves ? seeNext(card, ctx.config) : null;
  const statuses = statusChoices(card, ctx);
  const gaps = evidenceGaps({
    ...verifiedFacts(card, ctx.config),
    proofs,
    checks,
    prState,
    hasPr: card.pr !== null,
    awaiting,
    canSendBack,
    readOnly: readOnly !== null,
    // A bug's checks run, and its Accept is made, on its branch wherever it is (STORY-98, STORY-100); so is a merged
    // story's Accept (BUG-135).
    still: [...(card.type === "bug" ? (["run-checks"] as const) : []), ...(onBranch ? (["accept"] as const) : [])],
  });
  const held = holdOf(owned, ctx.config, readOnly === null);
  const notMerged = card.type === "story" ? notMergedOf(card) : null;
  const mergedInto = card.history.findLast((e) => e.field === "merged")?.to ?? null;
  const uat = uatOf(card, ctx.cards, ctx.config);
  const knowledge = awaiting ? acceptKnowledge(card) : null;
  const review = awaiting ? acceptReview(card) : null;
  const view: CardView = {
    id: card.id,
    type: card.type,
    title: card.title,
    status: card.status,
    statusOptions: moves ? statuses.filter((o) => o.value === card.status || o.value === next?.stage) : statuses,
    parent: card.parent,
    parentOptions: parentChoices(card, ctx),
    description: card.description,
    evidence: marks,
    ladder: evidenceLadder(marks, proofs, unverifiedStory(card, ctx.config)),
    gaps,
    acs: card.acs.map((ac, i) => {
      const p = proof(i);
      const run = p === "passed" ? runs.get(i + 1) : undefined;
      const evidence = ac.evidence ? { evidence: ac.evidence } : {};
      const standing = acStanding(ac.done, p);
      return { text: ac.text, done: ac.done, test: ac.test, proof: p, standing, ...(run ? { run } : {}), ...evidence };
    }),
    tasks: card.tasks.map((t) => ({ text: t.text, done: t.done })),
    notes: card.notes,
    pr: card.pr,
    stories: storiesOf(card, ctx.cards),
    owner: locationLabel(owned.owner),
    readOnly,
    ...(checks ? { checks } : {}),
    ...(prState ? { prState } : {}),
    ...(awaiting ? { awaiting: true as const } : {}),
    ...(onBranch ? { acceptOnBranch: true as const } : {}),
    ...(moves ? { moveOnBranch: true as const } : {}),
    ...(next ? { mergedNext: next } : {}),
    ...(canSendBack && acceptedUnverified(card, ctx.config) ? { sendBack: true as const } : {}),
    ...(knowledge ? { knowledge } : {}),
    ...(review ? { review } : {}),
    ...(waitsForInbox(card, ctx.config) ? { inboxWaits: handInOf(card)?.pending.length ?? 0 } : {}),
    ...(notStartableReason(card, card.id) === null ? { startable: true as const } : {}),
    ...(!prState?.closedOff && mergeRefusal(owned, card.id, ctx.config, readOnly === null) === null
      ? { mergeable: true as const }
      : {}),
    ...(abandonRefusal(owned, card.id, ctx.config, readOnly === null) === null ? { abandonable: true as const } : {}),
    ...(isMerged(card) && card.type === "story" ? { merged: true as const } : {}),
    ...(mergedInto && card.type === "story" ? { mergedInto } : {}),
    ...(held === undefined ? {} : { held }),
    ...(notMerged ? { notMerged: notMerged.reason } : {}),
    ...(uat ? { uat } : {}),
    ...(draftChat === null
      ? {}
      : { draftChat, draftStories: ctx.cards.filter((c) => c.type === "story" && c.parent === card.id).length }),
  };
  return owned.ownerUnread ? unreadView(view) : view;
}
