// The local server's card side, as a fake: cards held in memory, edited with work-format's own rules.
import {
  applyCardEdit,
  notStartableReason,
  notSpawnableReason,
  startedFeature,
  startedStory,
  storyBranchName,
  buildCardView,
  buildWorkList,
  DEFAULT_CONFIG,
  draftStories,
  type FeatureMergeState,
  planApproval,
  type StoryTurn,
  type Card,
  type CardChecks,
  withPrStatus,
  type CardPr,
  type CardView,
  type OwnedCard,
  type ProjectConfig,
  type UatMergeRead,
  type WorkList,
  uatWithRead,
  withUatChecks,
} from "@featra/work-format";
import type { CardBridge, CardUpdate } from "../src/card-pane.ts";
import { clearDesignReviewFake, previewFake, withProof, type CardProof } from "./card-server-proof.ts";
import { featureEndFakes, type FeatureActions } from "./card-server-features.ts";
import { featureBranch, owned } from "./card-server-owners.ts";
import { storyEndFakes, type StoryEndAnswers } from "./card-server-story-end.ts";
import { storyFlowFakes, withMarkDone, type StoryFlowActions } from "./card-server-story-flow.ts";
import { uatFake, type UatFakeContext } from "./card-server-uat.ts";
import type { UatBridge } from "../src/uat.ts";
import { firstUpdate } from "./first-update.ts";

/** The card actions a test can set the server's answer to; each left out, the fake does what the server does. */
export type ReviewAnswers = Partial<
  Pick<
    CardBridge,
    | "approve"
    | "reject"
    | "start"
    | "startStory"
    | "rerunChecks"
    | "createPr"
    | "previewStory"
    | "clearDesignReview"
    | StoryFlowActions
    | FeatureActions
  >
> &
  StoryEndAnswers;

export type { CardProof };

/** The time the fake server stamps on a card edit. */
export const EDIT_AT = "2026-11-05T12:00:00Z";

/** What a card says on the server whose worktree's folder, or the files in it, is missing (BUG-157). */
export const LOST_WORDS = {
  folder: "The folder D:\\work\\5 is missing. Bring it back.",
  files: "The folder D:\\work\\5 is missing files from its last commit. Put them back.",
} as const;

const replace = (cards: Card[], card: Card) => cards.map((c) => (c.id === card.id ? card : c));

/**
 * Each folder's cards, owned by main and checked out. `listChanged` hears the folder's new Work list, built by
 * work-format, whenever its cards change; `calls` records each update.
 */
export function fakeCardServer(
  given: Record<string, Card[]>,
  calls: string[],
  listChanged: (dir: string, list: WorkList) => void,
  /** What the server answers to Send back. */
  sendBack: CardBridge["sendBack"] = async () => ({ ok: true, recorded: true }),
  /** What the server answers to Approve and Reject; left out, the fake does what the server does to the cards. */
  review: ReviewAnswers = {},
  /** The chat the server starts for a story, and whether it waits for a slot: what a Start makes besides the card change. */
  storySession: (dir: string, story: Card, feature: Card) => { chat: string; queued: boolean } = () => ({
    chat: "story-chat",
    queued: false,
  }),
  /** The server's side of a story's session for Stop and Resume: its turn, and taking it out of the queue. */
  agents: { turn: (dir: string, id: string) => StoryTurn; drop: (dir: string, id: string) => void } = {
    turn: () => ({ running: false, queued: false, stalled: false }),
    drop: () => {},
  },
  /** What the server's checks say about a story's card: absent when CI runs them. */
  checksOf: (dir: string, id: string) => CardChecks | undefined = () => undefined,
  /** What the server knows of a story's PR (STORY-11): on its card, and its state on the story's Work row. */
  prOf: (dir: string, id: string) => CardPr | undefined = () => undefined,
  /** Whether the server finds an accepted feature can merge to main now, and why not (STORY-14). */
  mergeOf: (dir: string, id: string) => FeatureMergeState | undefined = () => undefined,
  /** What the server adds to a story's card from its proof (STORY-25): why screenshots weren't taken, and Preview. */
  proofOf: (dir: string, id: string) => CardProof | undefined = () => undefined,
  /** Each project's settings the server reads its cards with: UAT on or off (STORY-93). */
  configOf: (dir: string) => ProjectConfig = () => DEFAULT_CONFIG,
  /** The UAT run (STORY-94): the merge as the server last read it, and its answer to a Pass or Fail when a test sets it. */
  uat: Pick<UatFakeContext, "answer" | "lead"> & {
    readOf?: (dir: string, id: string) => UatMergeRead | undefined;
  } = {},
  /** The cards on their feature's branch that no checkout has (STORY-98): read-only here. */
  away: (dir: string, id: string) => boolean = () => false,
  /** The cards whose worktree's folder, or the files in it, is missing (BUG-157): only shown. */
  lost: (dir: string, id: string) => OwnedCard["lost"] = () => undefined,
) {
  const cardSets = new Map(Object.entries(given));
  /** What each folder's cards say in their last commit: what they said at first, or at the test's last `commit`. */
  const committed = new Map(cardSets);
  /** The folder's cards as the server has them: one that is lost is as its last commit has it. */
  const cardsOf = (dir: string) => {
    const was = new Map(committed.get(dir)?.map((c) => [c.id, c]));
    return cardSets.get(dir)?.map((c) => (lost(dir, c.id) ? (was.get(c.id) ?? c) : c));
  };
  const ownedIn =
    (dir: string) =>
    (card: Card): OwnedCard => ({
      ...owned(card, away(dir, card.id)),
      ...(lost(dir, card.id) ? { ownerUnread: true as const, lost: lost(dir, card.id) } : {}),
    });
  const watchers = new Map<string, Set<(u: CardUpdate) => void>>();
  /** Who else hears a folder's cards change: the review screen's fake (STORY-69). */
  const changes = new Set<(dir: string) => void>();
  const viewOf = (dir: string, id: string): CardView | null => {
    const cards = cardsOf(dir) ?? [];
    const card = cards.find((c) => c.id === id);
    if (!card) return null;
    const home = !away(dir, id);
    const view = buildCardView(
      ownedIn(dir)(card),
      home,
      { config: configOf(dir), cards },
      checksOf(dir, id),
      prOf(dir, id),
    );
    const read = (v: CardView) => uatWithRead(v, uat.readOf?.(dir, id));
    // As the server: a card only shown keeps what is known of it, and gets no action added (BUG-157).
    const gone = lost(dir, id);
    if (view.unread) return read(gone ? { ...view, readOnly: LOST_WORDS[gone] } : view);
    return withProof(read(withMarkDone(view, card, prOf(dir, id))), proofOf(dir, id));
  };
  const listOf = (dir: string): WorkList | null => {
    const cards = cardsOf(dir);
    if (!cards) return null;
    const canEdit = (o: OwnedCard) => !away(dir, o.card.id) && !lost(dir, o.card.id);
    const list = buildWorkList({ cards: cards.map(ownedIn(dir)), stale: [], problems: [] }, configOf(dir), canEdit);
    const withPrs = withPrStatus(list, (id) => {
      const pr = prOf(dir, id);
      return pr?.status ? { ...pr.status, elsewhere: pr.elsewhere } : undefined;
    });
    return withUatChecks(withPrs, (id) => uat.readOf?.(dir, id));
  };
  /** The server pushes the folder's new list and each watched card (null when it is gone). */
  const push = (dir: string) => {
    listChanged(dir, listOf(dir) as WorkList);
    for (const c of changes) c(dir);
    for (const [key, set] of watchers) {
      const [d, id] = JSON.parse(key) as [string, string];
      if (d === dir) for (const l of set) l({ view: viewOf(dir, id), loading: false, error: null });
    }
  };
  /** The server sees the folder's cards change. */
  const changed = (dir: string, card: Card) => {
    const cards = cardSets.get(dir) ?? [];
    // A card the folder doesn't have yet is one an agent just made (a draft).
    cardSets.set(dir, cards.some((c) => c.id === card.id) ? replace(cards, card) : [...cards, card]);
    push(dir);
  };
  /** The server deletes cards. */
  const removed = (dir: string, ids: string[]) => {
    cardSets.set(
      dir,
      (cardSets.get(dir) ?? []).filter((c) => !ids.includes(c.id)),
    );
    push(dir);
  };
  const bridge: CardBridge & UatBridge = {
    watchCard: (dir, id, listener) => {
      const key = JSON.stringify([dir, id]);
      const set = watchers.get(key) ?? new Set();
      watchers.set(key, set.add(listener));
      return firstUpdate(
        () => listener({ view: viewOf(dir, id), loading: false, error: null }),
        () => void set.delete(listener),
      );
    },
    // What the server does: apply the edit to the owner's card with work-format's rules, then push the change.
    updateCard: async (dir, id, edit) => {
      calls.push(`updateCard:${dir}:${id}:${edit.field}`);
      const cards = cardSets.get(dir) ?? [];
      const card = cards.find((c) => c.id === id);
      if (!card) return { ok: false, error: "That card is gone.", view: null };
      const r = applyCardEdit(card, edit, { config: configOf(dir), cards }, "user", EDIT_AT);
      if (!r.ok) return { ok: false, error: r.error, view: viewOf(dir, id) };
      changed(dir, r.card);
      return { ok: true, view: viewOf(dir, id) as CardView };
    },
    // Send back is the server's to prove (ordering, validation, history): the fake only records the call and answers
    // what the test sets, by default that the chat has it and history does too.
    sendBack: async (dir, id, reason) => {
      calls.push(`sendBack:${dir}:${id}:${reason}`);
      return sendBack(dir, id, reason);
    },
    // Approve and Reject are the server's to prove (git, the commit, the files): the fake records the call and, unless a
    // test sets the answer, changes the cards as the server does, with work-format's own rules.
    approve: async (dir, id) => {
      calls.push(`approve:${dir}:${id}`);
      if (review.approve) return review.approve(dir, id);
      const plan = planApproval(id, cardSets.get(dir) ?? [], EDIT_AT);
      if (!plan.ok) return { ok: false, error: plan.error };
      removed(
        dir,
        plan.drop.map((c) => c.id),
      );
      changed(dir, plan.feature);
      return { ok: true };
    },
    // Start is the server's to prove (git, the branch): the fake records the call and, unless a test sets the answer,
    // makes the feature active as work-format's rules say.
    start: async (dir, id) => {
      calls.push(`start:${dir}:${id}`);
      if (review.start) return review.start(dir, id);
      const feature = (cardSets.get(dir) ?? []).find((c) => c.id === id);
      const why = notStartableReason(feature, id);
      if (why !== null || !feature) return { ok: false, error: why ?? "That card is gone." };
      changed(dir, startedFeature(feature, "user", EDIT_AT));
      return { ok: true };
    },
    // Starting a story is the server's to prove (git, the worktree, the queue): the fake records the call and, unless a
    // test sets the answer, applies work-format's rules and the story's card as started.
    startStory: async (dir, id) => {
      calls.push(`startStory:${dir}:${id}`);
      if (review.startStory) return review.startStory(dir, id);
      const cards = cardSets.get(dir) ?? [];
      const story = cards.find((c) => c.id === id);
      const feature = cards.find((c) => c.id === story?.parent);
      const why = notSpawnableReason(story, feature, feature ? `feature/${feature.id}` : null, id);
      if (why !== null || !story || !feature) return { ok: false, error: why ?? "That card is gone." };
      const session = storySession(dir, story, feature);
      if (!session.queued) {
        changed(
          dir,
          startedStory(
            story,
            {
              agent: "claude",
              role: "developer",
              model: "opus",
              reasoning: "high",
              session: session.chat,
              branch: storyBranchName(story),
            },
            "user",
            EDIT_AT,
          ),
        );
      }
      return { ok: true, ...session };
    },
    // Re-run is the server's to prove (the run, the lane): the fake records the call.
    rerunChecks: async (dir, id) => {
      calls.push(`rerunChecks:${dir}:${id}`);
      return review.rerunChecks ? review.rerunChecks(dir, id) : { ok: true };
    },
    // Create PR is the server's to prove (git, gh, the lane): the fake records the call.
    createPr: async (dir, id) => {
      calls.push(`createPr:${dir}:${id}`);
      return review.createPr ? review.createPr(dir, id) : { ok: true };
    },
    previewStory: previewFake(calls, review.previewStory),
    clearDesignReview: clearDesignReviewFake(calls, review.clearDesignReview),
    ...storyFlowFakes({
      cardsIn: (dir) => cardSets.get(dir) ?? [],
      changed,
      calls,
      review,
      at: EDIT_AT,
      owned,
      featureBranch,
      agents,
    }),
    ...featureEndFakes({ cardsIn: (dir) => cardSets.get(dir) ?? [], changed, calls, review, at: EDIT_AT, configOf }),
    ...uatFake({ cardsIn: (dir) => cardSets.get(dir) ?? [], changed, calls, at: EDIT_AT, configOf, ...uat }),
    ...storyEndFakes({
      cardsIn: (dir) => cardSets.get(dir) ?? [],
      changed,
      removed,
      calls,
      review,
      at: EDIT_AT,
      owned,
    }),
    reject: async (dir, id) => {
      calls.push(`reject:${dir}:${id}`);
      if (review.reject) return review.reject(dir, id);
      const cards = cardSets.get(dir) ?? [];
      removed(dir, [id, ...draftStories(id, cards).map((c) => c.id)]);
      return { ok: true };
    },
  };
  return {
    bridge,
    listOf,
    /** A card changes outside the pane (an agent, an editor). */
    changed,
    /** The folder's cards are committed as they are now, as an agent does. */
    commit: (dir: string) => void committed.set(dir, cardSets.get(dir) ?? []),
    /** Cards the server no longer finds. */
    removed,
    /** The folder's cards as the server holds them now. */
    cardsIn: (dir: string) => cardSets.get(dir) ?? [],
    viewOf,
    /** What the server finds stops a feature's merge, as the test sets it (STORY-14, STORY-70). */
    mergeOf,
    /** Calls back on each change of a folder's cards; returns the stop. */
    onChange: (listener: (dir: string) => void) => {
      changes.add(listener);
      return () => void changes.delete(listener);
    },
    /** How many card watches are open. */
    watching: () => [...watchers.values()].reduce((n, s) => n + s.size, 0),
  };
}
