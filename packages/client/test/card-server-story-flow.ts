// The fake card server's Stop and Resume, Accept and Send back, and Merge of a story, with work-format's rules.
import {
  acceptanceRefusal,
  acceptedWithKnowledge,
  DEFAULT_CONFIG,
  handInOf,
  isStopped,
  markDoneRefusal,
  markedDoneAnyway,
  mergedStory,
  mergeRefusal,
  nextHandIn,
  offerMarkDone,
  resumedStory,
  resumeRefusal,
  reviewedChanges,
  sendBackRefusal,
  sentBackStory,
  stageTone,
  stopRefusal,
  stoppedStory,
  type Card,
  type CardPr,
  type CardView,
  type OwnedCard,
  type StoryTurn,
  UNVERIFIED_WHY,
  whyUnverified,
} from "@featra/work-format";
import type { CardBridge } from "../src/card-pane.ts";
import type { FeatureFakeContext } from "./card-server-features.ts";

export type StoryFlowActions =
  | "stopStory"
  | "resumeStory"
  | "acceptStory"
  | "markDone"
  | "sendBackStory"
  | "mergeStory";

export interface StoryFlowFakeContext extends Omit<FeatureFakeContext, "review" | "configOf"> {
  review: Partial<Pick<CardBridge, StoryFlowActions>>;
  /** Where the server finds the card: its owner copy. */
  owned: (card: Card) => OwnedCard;
  /** The feature branch a story merges into. */
  featureBranch: (story: Card) => string;
  /** The server's side of a story's session for Stop and Resume: its turn, and taking it out of the queue. */
  agents: { turn: (dir: string, id: string) => StoryTurn; drop: (dir: string, id: string) => void };
}

/** The card's view with Mark done anyway offered where the server does, for CI's checks of its PR as pr has them. */
export function withMarkDone(view: CardView, card: Card, pr: CardPr | undefined): CardView {
  if (markDoneRefusal(card, card.id, DEFAULT_CONFIG) !== null) return view;
  const verdict = pr?.status?.checks;
  const why = whyUnverified({ where: "ci", hasPr: card.pr !== null, verdict, folder: false, failedLast: false });
  return why === null ? view : offerMarkDone(view, why);
}

export function storyFlowFakes({
  cardsIn,
  changed,
  calls,
  review,
  at,
  owned,
  featureBranch,
  agents,
}: StoryFlowFakeContext): Pick<CardBridge, StoryFlowActions> {
  const find = (dir: string, id: string) => cardsIn(dir).find((c) => c.id === id);
  return {
    // Stop and Resume are the server's to prove (the agent, the lane): the fake records the call and applies work-format's
    // rules to the card, as the server does once the agent has stopped or gone on.
    stopStory: async (dir, id) => {
      calls.push(`stopStory:${dir}:${id}`);
      if (review.stopStory) return review.stopStory(dir, id);
      const card = find(dir, id);
      const tone = card ? stageTone(card.status, DEFAULT_CONFIG) : "idle";
      // A story still queued, never started, just leaves the queue: its card is as it was.
      if (card?.type === "story" && card.agent === null && agents.turn(dir, id).queued) {
        agents.drop(dir, id);
        return { ok: true };
      }
      const why = stopRefusal(card, tone);
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      changed(dir, stoppedStory(card, "user", at));
      return { ok: true };
    },
    resumeStory: async (dir, id) => {
      calls.push(`resumeStory:${dir}:${id}`);
      if (review.resumeStory) return review.resumeStory(dir, id);
      const card = find(dir, id);
      const tone = card ? stageTone(card.status, DEFAULT_CONFIG) : "idle";
      const why = resumeRefusal(card, tone, agents.turn(dir, id));
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      // Only a Stopped story has a mark to clear; an idle session that ended without finishing just goes on.
      if (isStopped(card)) changed(dir, resumedStory(card, "user", at));
      return { ok: true };
    },
    // Accept and Send back are the server's to prove (the lane, the session): the fake records the call and applies
    // work-format's rules to the card, as the server does.
    // The knowledge review is read with work-format's rules too; writing the kept changes is the server's to prove.
    acceptStory: async (dir, id, kept) => {
      calls.push(`acceptStory:${dir}:${id}${kept === undefined ? "" : `:${JSON.stringify(kept)}`}`);
      if (review.acceptStory) return review.acceptStory(dir, id, kept);
      const card = find(dir, id);
      const why = acceptanceRefusal(card, id, DEFAULT_CONFIG);
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      const stored = handInOf(card);
      const read = stored ? reviewedChanges(stored.pending, kept) : null;
      if (read && !read.ok) return { ok: false, error: read.error };
      const after = stored ? nextHandIn(stored, "written", []) : null;
      changed(dir, acceptedWithKnowledge(card, DEFAULT_CONFIG, after, "no", at));
      return { ok: true };
    },
    // Why it isn't verified is the server's to read; the fake says that the PR's checks failed.
    markDone: async (dir, id) => {
      calls.push(`markDone:${dir}:${id}`);
      if (review.markDone) return review.markDone(dir, id);
      const card = find(dir, id);
      const why = markDoneRefusal(card, id, DEFAULT_CONFIG);
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      changed(dir, markedDoneAnyway(card, DEFAULT_CONFIG, UNVERIFIED_WHY.prFailed, at));
      return { ok: true };
    },
    sendBackStory: async (dir, id, reason, addCriterion) => {
      calls.push(`sendBackStory:${dir}:${id}:${reason}:${addCriterion}`);
      if (review.sendBackStory) return review.sendBackStory(dir, id, reason, addCriterion);
      const card = find(dir, id);
      const why = sendBackRefusal(card, id, DEFAULT_CONFIG);
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      changed(dir, sentBackStory(card, DEFAULT_CONFIG, reason, addCriterion, "user", at));
      return { ok: true, recorded: true };
    },
    // Merging is the server's to prove (git, gh, the worktree): the fake refuses with work-format's rule, as the server
    // does for a card main owns, unless the test sets the answer.
    mergeStory: async (dir, id) => {
      calls.push(`mergeStory:${dir}:${id}`);
      if (review.mergeStory) return review.mergeStory(dir, id);
      const card = find(dir, id);
      const why = mergeRefusal(card && owned(card), id, DEFAULT_CONFIG, true);
      if (why !== null || !card) return { ok: false, error: why ?? "That card is gone." };
      changed(dir, mergedStory(card, featureBranch(card), "system", at));
      return { ok: true, remains: [] };
    },
  };
}
