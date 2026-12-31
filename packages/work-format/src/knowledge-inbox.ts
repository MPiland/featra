/**
 * Reviewing a finished story's knowledge in the Inbox (STORY-99, ADR 0067). Under Read only, or Propose edits with
 * acceptance off, a hand-in's changes wait on the card marked for the Inbox, and hold nothing back. Once the story is
 * merged into its feature they are one Inbox item, read from the card on the branch it merged into, so the item outlives
 * the story's branch. A bug's are one once it is done (STORY-100), and wait on its card, said there, until then. The
 * review is the Accept view's: each change kept or not, reworded by the same rules. Unlike Accept, Approve writes change
 * by change: one that no longer fits its file stays on the card with why, and the rest are written. Pure.
 */
import { changeId, changeName, type KnowledgeChange } from "./knowledge-change.ts";
import { handInOf, nextHandIn, type StoredChange, type StoredHandIn } from "./knowledge-card.ts";
import { planHandIn, type KnowledgeTexts, type PlanContext } from "./knowledge-plan.ts";
import { renamedOnto, reviewedPending, reviewFile, reviewItems, unnumbered } from "./knowledge-review.ts";
import type { KnowledgeItem } from "./inbox.ts";
import { isMerged } from "./history.ts";
import type { Parsed } from "./knowledge-log.ts";
import { stageCategory } from "./config.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";

/** `n` of `one`, plural when it isn't 1: "1 change", "2 changes". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const KNOWLEDGE_INBOX_COPY = {
  kind: "Knowledge to review",
  approve: "Approve",
  dismiss: "Dismiss",
  /** What Approve did, said once it is done. */
  approved: (written: number, unfit: number) => {
    const done = `${count(written, "change", "changes")} written.`;
    return unfit === 0 ? done : `${done} ${unfit} didn't fit and ${unfit === 1 ? "is" : "are"} still waiting.`;
  },
  /** Approve and Dismiss, named with the card they act on. */
  approveLabel: (id: string) => `Approve ${id}'s knowledge`,
  dismissLabel: (id: string) => `Dismiss ${id}'s knowledge`,
  cancel: "Cancel",
  /** Dismiss drops every change: asked first. */
  confirmDismiss: (id: string) => `Dismiss all of ${id}'s knowledge changes? None is written.`,
  /** A bug's changes on its card, which reach the Inbox once it is done (STORY-100). */
  bugWaits: (n: number) => `${count(n, "knowledge change", "knowledge changes")} waiting for the Inbox once it's done.`,
} as const;

export const KNOWLEDGE_INBOX_MESSAGES = {
  gone: (id: string) => `${id} has no knowledge changes waiting.`,
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was written.`,
  busy: (branch: string) =>
    `${branch} changed, or its knowledge files have changes not yet committed, so nothing was written. Try again.`,
  /** The card's copy where its branch is open has changes not in the branch: writing would lose them. */
  edited: (id: string) =>
    `${id}'s card has changes that aren't committed yet, so nothing was written. Commit or undo them, then try again.`,
  noCard: (id: string, branch: string) => `${id}'s card isn't on ${branch}, so nothing was written.`,
  undone: "Nothing was written.",
  /** Done on the feature's branch, but not on the card in the folder that outlived the merge; before why (BUG-136). */
  savedInFeature: (id: string) =>
    `Your review of ${id}'s knowledge is saved in its feature, but not in its own folder yet. Do it again to finish.`,
  /** The feature has another review, saved before the folder's card could be written (BUG-149). */
  reviewed: (id: string) => `An earlier review of ${id}'s knowledge was already saved, so this one wasn't used.`,
  taken: (name: string, file: string) => `${file} already has "${name}". Give it another name.`,
  /** The plan refused the changes without saying why. */
  unplanned: "The knowledge changes couldn't be written. Try again.",
} as const;

/**
 * Whether `card` is finished as the Inbox reads it: a story merged into its feature, so its card is on that branch (or
 * the base branch), never its own. Done alone isn't: a Done story's card may still have changes in its worktree, which
 * its merge commits. A bug is finished once done (STORY-100): it has no worktree, so its card is on its branch already.
 */
export const finishedWork = (card: Card, config: ProjectConfig): boolean =>
  card.type === "story"
    ? isMerged(card)
    : card.type === "bug" && card.status !== CANCELLED && stageCategory(card.status, config) === "done";

/** Whether `card`'s changes wait for an Inbox it hasn't reached yet: a bug's, said on its card until it is done. */
export const waitsForInbox = (card: Card, config: ProjectConfig): boolean =>
  card.type === "bug" &&
  !finishedWork(card, config) &&
  (handInOf(card)?.inbox ?? false) &&
  (handInOf(card)?.pending.length ?? 0) > 0;

/** The Inbox item for `card` of project `project`: its waiting changes once it is finished, else null. */
export function knowledgeItemOf(project: string, card: Card, config: ProjectConfig): KnowledgeItem | null {
  const stored = handInOf(card);
  if (!stored || stored.pending.length === 0 || !finishedWork(card, config)) return null;
  const since = card.history.at(-1)?.at ?? "";
  return { project, card: card.id, title: card.title, since, changes: reviewItems(stored.pending) };
}

/** One change Approve couldn't write: where it was in the list, and why. */
interface Unfit {
  index: number;
  problem: string;
}

/** The change number a planner's problem names ("Change 2: ..."), counted from 0; null when it names none. */
function changeIndex(problem: string): number | null {
  const n = /^Change (\d+): /.exec(problem)?.[1];
  return n === undefined ? null : Number(n) - 1;
}

/**
 * A plan's `errors` over `changes` changes, sorted by change: each change's problems, unnumbered. One that names none of
 * them (the files themselves) is no change's: the whole plan's `error`, so none is marked unfit for it.
 */
export function problemsByChange(
  errors: readonly string[],
  changes: number,
): Map<number, string[]> | { error: string } {
  const bad = new Map<number, string[]>();
  const whole: string[] = [];
  for (const problem of errors) {
    const i = changeIndex(problem);
    if (i === null || i < 0 || i >= changes) whole.push(problem);
    else bad.set(i, [...(bad.get(i) ?? []), unnumbered(problem)]);
  }
  if (whole.length > 0 || bad.size === 0) {
    return { error: (whole.length ? whole : errors).join(" ") || KNOWLEDGE_INBOX_MESSAGES.unplanned };
  }
  return bad;
}

/**
 * `changes` planned one by one, where `planHandIn` plans all or none: a change it refuses is left out with its problem,
 * and the rest planned again, until what is left fits. A change can stop fitting once another is left out (a removal of
 * an entry another adds), so it loops; each round leaves out at least one, so it ends. A problem that names no change
 * is the whole plan's `error`, and nothing is planned.
 */
export function planEach(files: KnowledgeTexts, changes: readonly KnowledgeChange[], ctx: PlanContext) {
  let left = changes.map((change, index) => ({ change, index }));
  const unfit: Unfit[] = [];
  for (;;) {
    const plan = planHandIn(
      files,
      left.map((l) => l.change),
      ctx,
    );
    if (plan.ok) return { plan, kept: left, unfit: unfit.toSorted((a, b) => a.index - b.index) };
    const bad = problemsByChange(plan.errors, left.length);
    if (!(bad instanceof Map)) return bad;
    for (const [i, problems] of bad) {
      const one = left[i];
      if (one) unfit.push({ index: one.index, problem: problems.join(" ") });
    }
    left = left.filter((_, i) => !bad.has(i));
  }
}

/** What Approve writes: the files' new texts, the card's hand-in after, and how many changes were and weren't written. */
export interface ApprovedHandIn {
  texts: Record<string, string>;
  stored: StoredHandIn;
  written: number;
  unfit: number;
}

/**
 * The Inbox's Approve of the changes waiting in `stored`, as `review` keeps and rewords them, against the branch's
 * `files`: refused whole only when the review is stale or a rewording breaks the rules, as at Accept. Each kept change
 * that fits is written; one that doesn't, or that a rewording names after an entry its file already has, waits on as
 * reworded, with why, for the user to reword again or dismiss.
 */
export function approveHandIn(
  stored: StoredHandIn,
  review: unknown,
  files: KnowledgeTexts,
  ctx: PlanContext,
): Parsed<ApprovedHandIn> {
  const kept = reviewedPending(stored.pending, review);
  if (!kept.ok) return kept;
  const changes = kept.value.map((k) => k.change);
  const each = planEach(files, changes, ctx);
  if ("error" in each) return { ok: false, error: each.error };
  const { plan, kept: fit, unfit } = each;
  const left: StoredChange[] = unfit.map(({ index, problem }) => stay(changes[index], problem));
  const taken = new Set(renamedOnto(stored.pending, plan.already));
  for (const k of fit)
    if (taken.has(k.change))
      left.push(stay(k.change, KNOWLEDGE_INBOX_MESSAGES.taken(changeName(k.change), reviewFile(k.change))));
  const order = (s: StoredChange) => changes.findIndex((c) => changeId(c) === s.id);
  const after = nextHandIn(stored, "written", plan.records);
  const pending = left.toSorted((a, b) => order(a) - order(b));
  const from = stored.from === undefined ? {} : { from: stored.from };
  return {
    ok: true,
    value: {
      texts: plan.texts,
      stored: pending.length ? { ...after, pending, ...from, inbox: true } : after,
      written: plan.records.length,
      unfit: pending.length,
    },
  };
}

/** A change that waits on after Approve, as reworded, with why it wasn't written. */
const stay = (change: KnowledgeChange | undefined, problem: string): StoredChange => {
  if (!change) throw new Error("A change left out of the plan must be one of the list.");
  return { id: changeId(change), change, markers: [], problem };
};

/** The card's hand-in once the Inbox's Dismiss drops every waiting change. */
export const dismissedHandIn = (stored: StoredHandIn): StoredHandIn => ({
  written: stored.written,
  pending: [],
  applied: stored.applied,
});
