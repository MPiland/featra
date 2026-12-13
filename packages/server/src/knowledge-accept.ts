/**
 * The knowledge a story or bug hands in under Propose edits, written when the user accepts it (STORY-98, ADR 0067).
 * The changes the review keeps, as reworded, are planned with work-format's `planHandIn` against the card's branch as
 * it is now, and land as one commit on that branch, made by plumbing as the hand-in's branch commit is, so no hook
 * runs and no file of the user's is touched; a checkout that has the branch (the story's worktree) is fast-forwarded,
 * which git refuses when one of those files has changes there. A change that no longer fits refuses the whole accept,
 * naming it, and nothing is written. The card itself is written after, by the Accept, as every mark is.
 */
import { randomBytes } from "node:crypto";
import {
  appliedIds,
  changeName,
  handInOf,
  namedProblems,
  nextHandIn,
  parseCard,
  planHandIn,
  renamedOnto,
  reviewedChanges,
  reviewFile,
  reviewWaits,
  serializeCard,
  KNOWLEDGE_REVIEW_MESSAGES,
  type BranchAt,
  type Card,
  type ChangeRecord,
  type OwnedCard,
  type StoredHandIn,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { ownCommitOf } from "./check-evidence.ts";
import type { runGit } from "./git-run.ts";
import {
  branchOf,
  branchTip,
  sessionOf,
  outsideOnBranch,
  tipOf,
  type BranchTip,
  type CommitFile,
  type TreeCopy,
} from "./knowledge-branch.ts";
import { readKnowledge } from "./knowledge-copy.ts";
import { createMergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export const ACCEPT_KNOWLEDGE_ERRORS = {
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was accepted.`,
  busy: (branch: string) =>
    `${branch} changed, or its checkout has changes to the knowledge files, so nothing was accepted. Try again.`,
  outside: outsideOnBranch,
} as const;

/** The knowledge commit's message. */
export const acceptKnowledgeMessage = (id: string) => `${id}: knowledge accepted`;

/** The message of a bug's Accept committed onto its feature's branch with no knowledge to write (STORY-98). */
export const acceptedMessage = (id: string) => `${id}: accepted by the user`;

export interface KnowledgeAcceptDeps {
  now: () => Date;
  newId?: () => string;
  gitCommand?: string;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
}

/** What accepting did to the card's knowledge: its hand-in now, and whether a commit moved its branch. */
export interface AcceptedKnowledge {
  stored: StoredHandIn;
  moved: boolean;
}

export function createKnowledgeAccept({
  now,
  newId = () => randomBytes(4).toString("hex"),
  gitCommand,
  gitRun,
}: KnowledgeAcceptDeps) {
  const git = createMergeGit(gitCommand, gitRun);

  /** Whether a knowledge commit on `branch` was made; throws why not when git refused it. */
  function settled(branch: string, done: Awaited<ReturnType<typeof git.commitCardOn>>): boolean {
    if (done === "missing") throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.noBranch(branch));
    if (done !== "made" && done !== "same") throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.busy(branch));
    return done === "made";
  }

  /** Commits `files` on the branch from its tip, with the card as it is there: its Accept is written after, as a mark. */
  async function commit(at: BranchTip, owned: OwnedCard, files: CommitFile[]) {
    const card = await at.copy.read(owned.path);
    const input = { path: owned.path, text: card, message: acceptKnowledgeMessage(owned.card.id), files };
    return settled(at.branch, await git.commitCardOn(at.top, at.branch, input, { parent: at.tip }));
  }

  /** The branch `owned`'s knowledge lands on, at its tip now, and a copy of it there to plan on. */
  const tipNow = (scan: Scan, owned: OwnedCard) => branchTip(git, scan, owned, ACCEPT_KNOWLEDGE_ERRORS.noBranch);

  /**
   * The files the changes waiting on `card` that `review` keeps write on `copy`, and what its hand-in becomes; null when
   * none wait. Throws, planning nothing, when the review is stale, a kept change no longer fits, or a renamed term or
   * note would be dropped.
   */
  async function planned(card: Card, review: unknown, copy: TreeCopy) {
    const stored = handInOf(card);
    // Changes marked for the Inbox wait there once the work is finished, whatever its Accept (STORY-99).
    if (!stored || !reviewWaits(card)) {
      if (Array.isArray(review) && review.length > 0) throw new ApiError(KNOWLEDGE_REVIEW_MESSAGES.stale);
      return null;
    }
    const kept = reviewedChanges(stored.pending, review);
    if (!kept.ok) throw new ApiError(kept.error);
    const after = (records: ChangeRecord[], list: CommitFile[]) => ({
      stored: nextHandIn(stored, "written", records),
      list,
    });
    if (kept.value.length === 0) return after([], []);
    const read = await readKnowledge(copy);
    const plan = planHandIn(read.files, kept.value, {
      card: card.id,
      date: now().toISOString().slice(0, 10),
      session: sessionOf(stored, "Accepted"),
      newId,
      adrs: read.adrs,
      adrIndex: read.index,
      applied: appliedIds(stored),
    });
    if (!plan.ok) throw new ApiError(KNOWLEDGE_REVIEW_MESSAGES.noFit(namedProblems(plan.errors, kept.value)));
    const [taken] = renamedOnto(stored.pending, plan.already);
    if (taken) throw new ApiError(KNOWLEDGE_REVIEW_MESSAGES.taken(changeName(taken), reviewFile(taken)));
    const list = Object.entries(plan.texts).map(([path, text]) => ({ path: read.place(path).path, text }));
    for (const file of list) await copy.guard?.(file.path);
    return after(plan.records, list);
  }

  return {
    /** Where `owned`'s branch is now: its tip, and the commit its upstream was last pushed at (none without one). */
    async branchAt(scan: Scan, owned: OwnedCard): Promise<BranchAt> {
      const top = scan.collected.paths.top;
      const [tip, pushed] = await Promise.all([
        tipOf(git, scan, owned),
        git.commitOf(top, `refs/heads/${branchOf(scan, owned)}@{upstream}`),
      ]);
      return { tip, pushed };
    },

    /** The own commit of bug `owned` (ADR 0068): what its Verified is for, which its branch's tip may be past. */
    ownCommit: (scan: Scan, owned: OwnedCard) => ownCommitOf(git, scan, owned),

    /**
     * Writes the waiting changes of `owned` that `review` keeps onto its branch: what its hand-in becomes, or null when
     * none wait. Throws, writing nothing, when the review is stale or a kept change no longer fits.
     */
    async land(scan: Scan, owned: OwnedCard, review: unknown): Promise<AcceptedKnowledge | null> {
      const at = await tipNow(scan, owned);
      const plan = await planned(owned.card, review, at.copy);
      if (plan === null) return null;
      const moved = plan.list.length > 0 && (await commit(at, owned, plan.list));
      return { stored: plan.stored, moved };
    },

    /**
     * Accepts bug `owned` on its feature's branch, which no checkout has (STORY-98): its card as `accepted` leaves it,
     * read at the branch's tip, and the waiting changes `review` keeps, as one commit, so neither lands without the other.
     * `refusal` is checked on that card first, so a card already accepted is told so, not that its review is stale.
     * `accepted` is told whether knowledge files are written with it, which moves the bug's own commit (STORY-100).
     */
    async acceptOnBranch(
      scan: Scan,
      owned: OwnedCard,
      review: unknown,
      refusal: (card: Card) => string | null,
      accepted: (card: Card, stored: StoredHandIn | null, writes: boolean) => Card,
    ): Promise<void> {
      const at = await tipNow(scan, owned);
      const text = await at.copy.read(owned.path);
      if (text === null) throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.noBranch(at.branch));
      const card = parseCard(text);
      const refused = refusal(card);
      if (refused !== null) throw new ApiError(refused);
      const plan = await planned(card, review, at.copy);
      const next = serializeCard(accepted(card, plan?.stored ?? null, (plan?.list.length ?? 0) > 0));
      const message = plan?.list.length ? acceptKnowledgeMessage(card.id) : acceptedMessage(card.id);
      const input = { path: owned.path, text: next, message, files: plan?.list ?? [] };
      settled(at.branch, await git.commitCardOn(at.top, at.branch, input, { parent: at.tip, bare: true }));
    },
  };
}

export type KnowledgeAccept = ReturnType<typeof createKnowledgeAccept>;
