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
  handInOf,
  namedProblems,
  nextHandIn,
  planHandIn,
  reviewedChanges,
  KNOWLEDGE_REVIEW_MESSAGES,
  type ChangeRecord,
  type OwnedCard,
  type StoredHandIn,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { runGit } from "./git-run.ts";
import { readKnowledge, treeCopy } from "./knowledge-copy.ts";
import { createMergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export const ACCEPT_KNOWLEDGE_ERRORS = {
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was accepted.`,
  busy: (branch: string) =>
    `${branch} changed, or its checkout has changes to the knowledge files, so nothing was accepted. Try again.`,
  outside: (file: string) => `${file} is a link on the branch, so the knowledge changes can't be written.`,
} as const;

/** The knowledge commit's message. */
export const acceptKnowledgeMessage = (id: string) => `${id}: knowledge accepted`;

/** Who the entries name when the hand-in didn't say who made it. */
const BY_USER = "Accepted by the user";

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

  /** Commits the files of `records` on `branch`, from `tip`, with the card as it is there. */
  async function commit(top: string, branch: string, tip: string, owned: OwnedCard, files: CommitFiles) {
    // The card as the branch has it (none when it isn't committed there): its Accept is written after, as a mark.
    const card = await files.copy.read(owned.path);
    const input = { path: owned.path, text: card, message: acceptKnowledgeMessage(owned.card.id), files: files.list };
    const done = await git.commitCardOn(top, branch, input, { parent: tip });
    if (done === "missing") throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.noBranch(branch));
    if (done !== "made" && done !== "same") throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.busy(branch));
    return done === "made";
  }

  return {
    /**
     * Writes the waiting changes of `owned` that `review` keeps onto its branch: what its hand-in becomes, or null when
     * none wait. Throws, writing nothing, when the review is stale or a kept change no longer fits.
     */
    async land(scan: Scan, owned: OwnedCard, review: unknown): Promise<AcceptedKnowledge | null> {
      const stored = handInOf(owned.card);
      if (!stored || stored.pending.length === 0) {
        if (Array.isArray(review) && review.length > 0) throw new ApiError(KNOWLEDGE_REVIEW_MESSAGES.stale);
        return null;
      }
      const kept = reviewedChanges(stored.pending, review);
      if (!kept.ok) throw new ApiError(kept.error);
      const after = (records: ChangeRecord[], moved: boolean) => ({
        stored: nextHandIn(stored, "written", records),
        moved,
      });
      if (kept.value.length === 0) return after([], false);

      const top = scan.collected.paths.top;
      const { owner } = owned;
      const branch = owner.kind === "main" ? scan.collected.git.baseBranch : owner.branch;
      const tip = await git.commitOf(top, `refs/heads/${branch}`);
      if (!tip) throw new ApiError(ACCEPT_KNOWLEDGE_ERRORS.noBranch(branch));
      const copy = treeCopy(git, top, tip, ACCEPT_KNOWLEDGE_ERRORS.outside);
      const read = await readKnowledge(copy);
      const plan = planHandIn(read.files, kept.value, {
        card: owned.card.id,
        date: now().toISOString().slice(0, 10),
        session: stored.from ?? BY_USER,
        newId,
        adrs: read.adrs,
        adrIndex: read.index,
        applied: appliedIds(stored),
      });
      if (!plan.ok) throw new ApiError(KNOWLEDGE_REVIEW_MESSAGES.noFit(namedProblems(plan.errors, kept.value)));
      const list = Object.entries(plan.texts).map(([path, text]) => ({ path: read.place(path).path, text }));
      for (const file of list) await copy.guard?.(file.path);
      const moved = list.length > 0 && (await commit(top, branch, tip, owned, { copy, list }));
      return after(plan.records, moved);
    },
  };
}

/** The files a knowledge commit writes, and the copy of the branch they were planned on. */
interface CommitFiles {
  copy: ReturnType<typeof treeCopy>;
  list: { path: string; text: string }[];
}

export type KnowledgeAccept = ReturnType<typeof createKnowledgeAccept>;
