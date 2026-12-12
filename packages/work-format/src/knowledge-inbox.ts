/**
 * Reviewing a finished story's or bug's knowledge in the Inbox (STORY-99, ADR 0067). Under Read only, or Propose edits
 * with acceptance off, a hand-in's changes wait on the card marked for the Inbox, and hold nothing back. Once the work
 * is finished (merged into its feature, or in a done stage, as a closed bug is) they are one Inbox item, read from the
 * card wherever it now is, so the item outlives the story's branch. The review is the Accept view's: each change kept
 * or not, reworded by the same rules. Unlike Accept, Approve writes change by change: one that no longer fits its file
 * stays on the card with why, and the rest are written. Pure.
 */
import { changeId, changeName, type KnowledgeChange } from "./knowledge-change.ts";
import { handInOf, nextHandIn, type StoredChange, type StoredHandIn } from "./knowledge-card.ts";
import { planHandIn, type KnowledgeTexts, type PlanContext } from "./knowledge-plan.ts";
import { renamedOnto, reviewedPending, reviewFile, reviewItems, unnumbered } from "./knowledge-review.ts";
import type { KnowledgeItem } from "./inbox.ts";
import { stageCategory } from "./config.ts";
import { isMerged } from "./history.ts";
import type { Parsed } from "./knowledge-log.ts";
import type { Card, ProjectConfig } from "./types.ts";

export const KNOWLEDGE_INBOX_COPY = {
  kind: "Knowledge to review",
  approve: "Approve",
  dismiss: "Dismiss",
  /** What Approve did, said once it is done. */
  approved: (written: number, unfit: number) =>
    unfit === 0 ? `${written} written.` : `${written} written. ${unfit} didn't fit and still wait.`,
} as const;

export const KNOWLEDGE_INBOX_MESSAGES = {
  gone: (id: string) => `${id} has no knowledge changes waiting.`,
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was written.`,
  busy: (branch: string) =>
    `${branch} changed, or its knowledge files have changes not yet committed, so nothing was written. Try again.`,
  outside: (file: string) => `${file} is a link on the branch, so the knowledge changes can't be written.`,
  taken: (name: string, file: string) => `${file} already has "${name}". Give it another name.`,
} as const;

/** Whether `card` is finished as the Inbox reads it: a story or bug merged into its feature, or in a done stage. */
export function finishedWork(card: Card, config: ProjectConfig): boolean {
  if (card.type !== "story" && card.type !== "bug") return false;
  return isMerged(card) || stageCategory(card.status, config) === "done";
}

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
 * `changes` planned one by one, where `planHandIn` plans all or none: a change it refuses is left out with its problem,
 * and the rest planned again, until what is left fits. A change can stop fitting once another is left out (a removal of
 * an entry another adds), so it loops; each round leaves out at least one, so it ends.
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
    const bad = new Map<number, string[]>();
    for (const problem of plan.errors) {
      const i = changeIndex(problem);
      const at = i !== null && i < left.length ? i : -1;
      bad.set(at, [...(bad.get(at) ?? []), unnumbered(problem)]);
    }
    const all = bad.get(-1);
    if (all || bad.size === 0) {
      const problem = (all ?? plan.errors).join(" ");
      unfit.push(...left.map((l) => ({ index: l.index, problem })));
      left = [];
      continue;
    }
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
  const { plan, kept: fit, unfit } = planEach(files, changes, ctx);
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
