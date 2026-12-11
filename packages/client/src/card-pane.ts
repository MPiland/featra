/**
 * The card pane's bridge and wording (ADR 0017): one card, live from its owner copy, and one-field edits saved to
 * that copy by the local server.
 */
import {
  normalizeCardUpdateResult,
  normalizeCardView,
  type AcProof,
  type CardEdit,
  type CardUpdateResult,
  type CardView,
} from "@featra/work-format/card-view";
import { normalizeAbandonWarning, type AbandonWarning } from "@featra/work-format/abandon-copy";
import { errorMessage, isRecord } from "@featra/work-format/guards";
import type { ReviewedChange } from "@featra/work-format";
import type { PrChecks, PrState } from "@featra/work-format/prs";
import type { ServerClient } from "./server-client.ts";

export type { CardEdit, CardUpdateResult, CardView };

/** What a card watch hears: the card now (null when it's gone or not yet read), and why it's out of date. */
export interface CardUpdate {
  view: CardView | null;
  loading: boolean;
  error: string | null;
}

export interface CardBridge {
  /** Calls back with the card now and on every change; returns the stop. */
  watchCard: (dir: string, id: string, listener: (update: CardUpdate) => void) => () => void;
  /** Saves one edit to the card's owner copy; answers with the card as it is after, or why not. */
  updateCard: (dir: string, id: string, edit: CardEdit) => Promise<CardUpdateResult>;
  /** Sends a draft feature back to its chat with the reason (STORY-50). */
  sendBack: (dir: string, id: string, reason: string) => Promise<SendBackResult>;
  /** Approves a draft feature: the server commits its cards to main (STORY-51). */
  approve: (dir: string, id: string) => Promise<ReviewResult>;
  /** Rejects a draft feature: the server deletes its cards (STORY-51). */
  reject: (dir: string, id: string) => Promise<ReviewResult>;
  /** Starts an approved feature: the server makes its branch and the feature is active there (STORY-52). */
  start: (dir: string, id: string) => Promise<ReviewResult>;
  /** Starts a story's agent in its own worktree; it is queued when the project is at its limit of story agents (STORY-9). */
  startStory: (dir: string, id: string) => Promise<StartStoryResult>;
  /**
   * Accepts a story or bug waiting in Acceptance: Accepted in its history, and Done when its evidence allows (STORY-23).
   * `review` says which waiting knowledge changes to write, as reworded (STORY-98); without it, all of them.
   */
  acceptStory: (dir: string, id: string, review?: ReviewedChange[]) => Promise<ReviewResult>;
  /** Sends a story in Acceptance back to its session with the reason, optionally as a new criterion (STORY-23). */
  sendBackStory: (dir: string, id: string, reason: string, addCriterion: boolean) => Promise<SendBackResult>;
  /** Clears a story's design review when its Dev Lead chat is gone: it moves on to Acceptance (STORY-73). */
  clearDesignReview: (dir: string, id: string) => Promise<ReviewResult>;
  /** Runs the story's checks again on this computer, whatever the last run said (STORY-56). */
  rerunChecks: (dir: string, id: string) => Promise<ReviewResult>;
  /** Stops the story's running turn and marks it Stopped; its stage and worktree stay (STORY-53). */
  stopStory: (dir: string, id: string) => Promise<ReviewResult>;
  /** Goes on in the stopped story's session, and clears Stopped (STORY-53). */
  resumeStory: (dir: string, id: string) => Promise<ReviewResult>;
  /** Pushes the story's branch and opens its PR through the user's gh (STORY-11). */
  createPr: (dir: string, id: string) => Promise<ReviewResult>;
  /** Merges a Verified story into its feature branch with a merge commit (STORY-12). */
  mergeStory: (dir: string, id: string) => Promise<MergeResult>;
  /** Starts the story's dev server in its worktree for Preview (STORY-25); its URL, or why it didn't start. */
  previewStory: (dir: string, id: string) => Promise<PreviewResult>;
  /** Holds a story back from auto-merge (`held`), or lets it go; recorded in its history (STORY-61). */
  holdStory: (dir: string, id: string, held: boolean) => Promise<ReviewResult>;
  /** What abandoning a story would lose, which the user confirms (STORY-58); or why it can't be abandoned. */
  abandonCheck: (dir: string, id: string) => Promise<AbandonCheck>;
  /** Abandons a story as confirmed with the warning's `token`: its card kept as Cancelled (`keep`), or deleted. */
  abandonStory: (dir: string, id: string, keep: boolean, token: string) => Promise<MergeResult>;
  /** Accepts a feature whose stories and bugs are all Done or Cancelled and merges it to main, in one (STORY-70). */
  approveFeature: (dir: string, id: string) => Promise<MergeResult>;
  /** Pushes a finished feature's branch and opens its PR to main (STORY-14). */
  createFeaturePr: (dir: string, id: string) => Promise<ReviewResult>;
  /** Runs a finished feature's checks on this computer again (STORY-14). */
  rerunFeatureChecks: (dir: string, id: string) => Promise<ReviewResult>;
  /** Merges an accepted feature to main with a merge commit (STORY-14): Approve's retry once its merge failed. */
  mergeFeature: (dir: string, id: string) => Promise<MergeResult>;
  /** Starts a feature's Tester again where none could start (STORY-93). */
  writeScenarios: (dir: string, id: string) => Promise<ReviewResult>;
}

/**
 * That a merge (or an abandon, STORY-58) went, with what it left behind (a worktree or branch that couldn't be
 * removed); or why not.
 */
export type MergeResult = { ok: true; remains: string[] } | { ok: false; error: string };

/** What abandoning a story would lose; or why it can't be abandoned. */
export type AbandonCheck = { ok: true; warning: AbandonWarning } | { ok: false; error: string };

/** A merge's or an abandon's answer as the bridge gives it. */
const ended = (call: Promise<unknown>): Promise<MergeResult> =>
  call.then(
    (r): MergeResult => ({
      ok: true,
      remains: isRecord(r) && Array.isArray(r.remains) ? r.remains.filter((x) => typeof x === "string") : [],
    }),
    (err: unknown): MergeResult => ({ ok: false, error: errorMessage(err) }),
  );

/** The chat the story's agent runs in, and whether it waits for a free slot; or why it didn't start. */
export type StartStoryResult = { ok: true; chat: string; queued: boolean } | { ok: false; error: string };

/** Whether Approve or Reject went through, or why not. */
export type PreviewResult = { ok: true; url: string } | { ok: false; error: string };

export type ReviewResult = { ok: true } | { ok: false; error: string };

/** Why a send-back didn't go, or that it did; `recorded` is false when the chat has it but history doesn't. */
export type SendBackResult = { ok: true; recorded: boolean } | { ok: false; error: string };

/** What Accept and Send back call: the story's id. */
export interface AcceptActions {
  accept: (id: string) => Promise<ReviewResult>;
  sendBack: (id: string, reason: string, addCriterion: boolean) => Promise<SendBackResult>;
}

export const sent = (r: unknown): SendBackResult => ({ ok: true, recorded: !(isRecord(r) && r.recorded === false) });
export const refused = (err: unknown): SendBackResult => ({ ok: false, error: errorMessage(err) });

export const CARD_COPY = {
  close: "Close card",
  resize: "Resize card pane",
  pane: (id: string) => `${id} card`,
  loading: "Loading…",
  gone: "This card isn't in the project any more.",
  status: "Status",
  parent: "Parent",
  title: "Title",
  story: "User story",
  storyEmpty: "Add the user story",
  notes: "Notes",
  notesEmpty: "Add notes",
  acs: "Acceptance criteria",
  tasks: "Tasks",
  stories: "Stories",
  backTo: (id: string) => `Back to ${id}`,
  sendBack: "Send back…",
  sendBackForm: "Send back",
  sendBackReason: "Reason",
  sendBackHint: "What should change?",
  sendBackSend: "Send",
  sendBackCancel: "Cancel",
  sendBackCriterion: "Add as acceptance criterion",
  accept: "Accept",
  acceptOf: (id: string) => `Accept ${id}`,
  sendBackOf: (id: string) => `Send back ${id}`,
  sendBackGone: "Its chat is gone.",
  sendBackUnrecorded: "Sent. Couldn't record it in history.",
  approve: "Approve",
  reject: "Reject",
  start: "Start",
  rejectAsk: (id: string, stories: number) => `Delete ${id} and its ${stories} ${stories === 1 ? "story" : "stories"}?`,
  rejectConfirm: "Delete",
  rejectCancel: "Cancel",
  pr: "PR",
  owner: (owner: string) => `Saved to ${owner}`,
  edit: (label: string) => `Edit ${label.toLowerCase()}`,
  now: (value: string) => `Now: ${value || "empty"}`,
  none: "None",
  proof: {
    passed: "Test passed",
    failed: "Test failed",
    missing: "Not in the report",
    linked: "No result yet",
    none: "No test yet",
  } satisfies Record<AcProof, string>,
  checks: {
    title: "Checks",
    running: "Checks running…",
    passed: "Checks passed",
    failed: "Checks failed",
    none: "No checks run yet",
    rerun: "Re-run",
    output: "Failing output",
  },
  count: (done: number, total: number, what: string) => `${done} of ${total} ${what}`,
} as const;

/** A story's PR on its card and its Work row (STORY-11). */
export const PR_COPY = {
  create: "Create PR",
  opening: "Opening PR…",
  state: { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" } satisfies Record<PrState, string>,
  checks: {
    passing: "Checks passing",
    failing: "Checks failing",
    pending: "Checks running",
  } satisfies Record<Exclude<PrChecks, "none">, string>,
  mark: { passing: "✓", failing: "✗", pending: "…" } satisfies Record<Exclude<PrChecks, "none">, string>,
  report: "Test report",
} as const;

const review = (call: Promise<unknown>): Promise<ReviewResult> =>
  call.then(
    (): ReviewResult => ({ ok: true }),
    (err: unknown): ReviewResult => ({ ok: false, error: errorMessage(err) }),
  );

/** The pane's bridge over the server client. */
export function serverCards(server: ServerClient): CardBridge {
  return {
    watchCard(dir, id, listener) {
      let last: CardView | null = null;
      return server.watch(
        "card.watch",
        { dir, id },
        {
          data: (raw) => {
            last = normalizeCardView(raw);
            listener({ view: last, loading: false, error: null });
          },
          error: (message) => listener({ view: last, loading: false, error: message }),
        },
      );
    },
    updateCard: (dir, id, edit) =>
      server.call("card.update", { dir, id, edit }).then(normalizeCardUpdateResult, (err: unknown) => ({
        ok: false,
        error: errorMessage(err),
        view: null,
      })),
    sendBack: (dir, id, reason) => server.call("draft.sendBack", { dir, id, reason }).then(sent, refused),
    acceptStory: (dir, id, kept) =>
      review(server.call("story.accept", { dir, id, ...(kept === undefined ? {} : { review: kept }) })),
    sendBackStory: (dir, id, reason, addCriterion) =>
      server.call("story.sendBack", { dir, id, reason, addCriterion }).then(sent, refused),
    approve: (dir, id) => review(server.call("draft.approve", { dir, id })),
    reject: (dir, id) => review(server.call("draft.reject", { dir, id })),
    start: (dir, id) => review(server.call("feature.start", { dir, id })),
    startStory: (dir, id) =>
      server.call("story.start", { dir, id }).then(
        (r): StartStoryResult =>
          isRecord(r) && typeof r.chat === "string"
            ? { ok: true, chat: r.chat, queued: r.queued === true }
            : { ok: false, error: errorMessage(new Error("Featra gave an unexpected answer.")) },
        (err: unknown): StartStoryResult => ({ ok: false, error: errorMessage(err) }),
      ),
    clearDesignReview: (dir, id) => review(server.call("story.clearDesignReview", { dir, id })),
    rerunChecks: (dir, id) => review(server.call("story.rerunChecks", { dir, id })),
    stopStory: (dir, id) => review(server.call("story.stop", { dir, id })),
    resumeStory: (dir, id) => review(server.call("story.resume", { dir, id })),
    createPr: (dir, id) => review(server.call("story.createPr", { dir, id })),
    mergeStory: (dir, id) => ended(server.call("story.merge", { dir, id })),
    holdStory: (dir, id, held) => review(server.call("story.hold", { dir, id, held })),
    previewStory: (dir, id) =>
      server.call("preview.start", { dir, id }).then(
        (r): PreviewResult =>
          isRecord(r) && typeof r.url === "string"
            ? { ok: true, url: r.url }
            : { ok: false, error: "Featra gave an unexpected answer." },
        (err: unknown): PreviewResult => ({ ok: false, error: errorMessage(err) }),
      ),
    abandonCheck: (dir, id) =>
      server.call("story.abandonCheck", { dir, id }).then(
        (r): AbandonCheck => {
          const warning = normalizeAbandonWarning(r);
          return warning
            ? { ok: true, warning }
            : { ok: false, error: errorMessage(new Error("Featra gave an unexpected answer.")) };
        },
        (err: unknown): AbandonCheck => ({ ok: false, error: errorMessage(err) }),
      ),
    abandonStory: (dir, id, keep, token) => ended(server.call("story.abandon", { dir, id, keep, token })),
    approveFeature: (dir, id) => ended(server.call("feature.approve", { dir, id })),
    createFeaturePr: (dir, id) => review(server.call("feature.createPr", { dir, id })),
    rerunFeatureChecks: (dir, id) => review(server.call("feature.rerunChecks", { dir, id })),
    mergeFeature: (dir, id) => ended(server.call("feature.merge", { dir, id })),
    writeScenarios: (dir, id) => review(server.call("feature.writeScenarios", { dir, id })),
  };
}

/** A browser tab has no folders, so no cards. */
export function noCards(error: string): CardBridge {
  return {
    watchCard(_dir, _id, listener) {
      listener({ view: null, loading: false, error });
      return () => {};
    },
    updateCard: async () => ({ ok: false, error, view: null }),
    sendBack: async () => ({ ok: false, error }),
    acceptStory: async () => ({ ok: false, error }),
    sendBackStory: async () => ({ ok: false, error }),
    approve: async () => ({ ok: false, error }),
    reject: async () => ({ ok: false, error }),
    start: async () => ({ ok: false, error }),
    startStory: async () => ({ ok: false, error }),
    clearDesignReview: async () => ({ ok: false, error }),
    rerunChecks: async () => ({ ok: false, error }),
    mergeStory: async () => ({ ok: false, error }),
    holdStory: async () => ({ ok: false, error }),
    previewStory: async () => ({ ok: false, error }),
    abandonCheck: async () => ({ ok: false, error }),
    abandonStory: async () => ({ ok: false, error }),
    stopStory: async () => ({ ok: false, error }),
    resumeStory: async () => ({ ok: false, error }),
    createPr: async () => ({ ok: false, error }),
    approveFeature: async () => ({ ok: false, error }),
    createFeaturePr: async () => ({ ok: false, error }),
    rerunFeatureChecks: async () => ({ ok: false, error }),
    mergeFeature: async () => ({ ok: false, error }),
    writeScenarios: async () => ({ ok: false, error }),
  };
}
