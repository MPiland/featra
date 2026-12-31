/**
 * The user's move of a merged story on to Acceptance or Done (BUG-136), by way of its review when that is still open
 * (BUG-148), and of a bug from review (BUG-146): by its card's status, or by clearing its design
 * review. Where the card would otherwise be read-only, or is still in a folder that outlived the merge, the move
 * is one commit of the card on the feature's branch, as the Accept that follows is, so it doesn't go with the folder
 * (kept-folder.ts). Where the feature is checked out and the folder is gone, the card is edited there as any card is.
 */
import { movedAlready, movesOnBranch, nextMove, parseCard, serializeCard, toIso, type Card } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { Found } from "./owned-card.ts";
import { writeAtomic } from "./atomic-write.ts";
import { cardTip, joinCopies, keepStage, keptAfterMerge, writeKept, type TipMessages } from "./kept-folder.ts";
import { createMergeGit } from "./merge-git.ts";
import type { runGit } from "./git-run.ts";
import type { Scan } from "./work-scan.ts";

export const MERGED_MOVE_MESSAGES = {
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was moved.`,
  noCard: (id: string, branch: string) => `${id}'s card isn't on ${branch}, so nothing was moved.`,
  edited: (id: string) =>
    `${id}'s card has changes that aren't committed yet where its feature's branch is open, so nothing was moved. Commit or undo them, then try again.`,
  undone: "Nothing was moved.",
  busy: (branch: string) => `${branch} changed meanwhile, so nothing was moved. Try again.`,
  /** The move is on the feature's branch, but not on the card in the folder that outlived the merge; before why. */
  savedInFeature: (id: string) =>
    `Your move of ${id} is saved in its feature, but not in its own folder yet. Do it again to finish.`,
} as const satisfies TipMessages & Record<string, unknown>;

/** The move's commit message. */
export const movedMessage = (id: string, stage: string) => `${id}: moved to ${stage} by the user`;

export interface MergedMoveDeps {
  now: () => Date;
  gitCommand?: string;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
  /** How a card reaches disk. Default: atomically. */
  write?: (file: string, text: string) => Promise<void>;
}

export function createMergedMove({ now, gitCommand, gitRun, write = writeAtomic }: MergedMoveDeps) {
  const git = createMergeGit(gitCommand, gitRun);

  return {
    /**
     * Whether the move of merged story or bug `found` to `to` is written on its feature's branch: with a kept folder, or with no
     * checkout, where only the move its card offers is made.
     */
    onBranch: (scan: Scan, found: Found, to: string | null): boolean => {
      if (keptAfterMerge(found) !== null) return true;
      const { config } = scan.collected;
      const { owned, root } = found;
      return root === null && movesOnBranch(owned, config) && nextMove(owned.card, config)?.stage === to;
    },

    /**
     * Moves the card to `to`: commits `change` of the card on its feature's branch, joined with the kept folder's, and then writes it there.
     * `change` throws why the card there can't take it. A card the branch has moved on already, as the folder's
     * couldn't be written then, is only finished in the folder. Answers the card as it is now.
     */
    async move(scan: Scan, found: Found, to: string, change: (card: Card) => Card): Promise<Card> {
      const { owned } = found;
      const kept = keptAfterMerge(found);
      const at = await cardTip(git, scan, kept?.landed ?? owned, MERGED_MOVE_MESSAGES);
      const card = kept ? await joinCopies(git, at, owned.card, MERGED_MOVE_MESSAGES) : parseCard(at.text);
      const { config } = scan.collected;
      const moved = kept && movedAlready(card, owned.card.status, to, config, toIso(now()));
      // The move is from the stage the user sees, whichever the feature's card is still in (BUG-149).
      const from = () => ({ ...keepStage(at, card, owned.card, MERGED_MOVE_MESSAGES), status: owned.card.status });
      const next = moved ?? change(kept ? from() : card);
      const text = serializeCard(next);
      const input = { path: at.path, text, message: movedMessage(card.id, next.status) };
      const made = await git.commitCardOn(at.top, at.branch, input, { parent: at.tip, bare: kept === null });
      if (made === "missing") throw new ApiError(MERGED_MOVE_MESSAGES.noBranch(at.branch));
      if (made !== "made" && made !== "same") throw new ApiError(MERGED_MOVE_MESSAGES.busy(at.branch));
      if (kept) await writeKept(kept.file, text, MERGED_MOVE_MESSAGES.savedInFeature(card.id), write);
      return next;
    },
  };
}

export type MergedMove = ReturnType<typeof createMergedMove>;
