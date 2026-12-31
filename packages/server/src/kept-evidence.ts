/**
 * What checks run on this computer say of a merged story whose folder is still there (BUG-145): saved on the card on its
 * feature's branch too, as what the user does to it is (kept-folder.ts), since that is the one left once the folder is
 * gone, when nothing can run them again. CI's result isn't saved twice: it is read from GitHub again then.
 */
import { checksRecordedMessage, errorMessage, serializeCard, type Card } from "@featra/work-format";
import { writeAtomic } from "./atomic-write.ts";
import { busyAs } from "./branch-place.ts";
import { saveKept, type keptAfterMerge, type TipMessages } from "./kept-folder.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export const KEPT_EVIDENCE_MESSAGES = {
  noBranch: (branch: string) => `The branch ${branch} is gone.`,
  noCard: (id: string, branch: string) => `${id}'s card isn't on ${branch}.`,
  edited: (id: string) => `${id}'s card has changes that aren't committed yet where its feature's branch is open.`,
  undone: "The checks weren't saved there.",
  busy: (id: string) => `${id}'s feature kept changing.`,
  savedInFeature: (id: string) => `${id}'s checks are saved in its feature, but not in its own folder.`,
  /** The log's line, before why. */
  folderOnly: (id: string) => `${id}'s checks are saved in its own folder only.`,
} as const satisfies TipMessages & Record<string, unknown>;

export interface KeptEvidenceDeps {
  git: MergeGit;
  log: (message: string) => void;
}

/**
 * Saves `change` of `card`, the kept folder's, on both. "again" when the feature's branch moved meanwhile and it isn't the
 * `last` try. When the feature's card can't take it, it is saved in the folder as it always was, with why in the log:
 * nobody waits for an answer here, and the checks are never lost for it.
 */
export async function recordKept(
  { git, log }: KeptEvidenceDeps,
  scan: Scan,
  kept: NonNullable<ReturnType<typeof keptAfterMerge>>,
  card: Card,
  change: (card: Card) => Card,
  last: boolean,
): Promise<true | "again"> {
  const { id } = card;
  let committed = false;
  let why = KEPT_EVIDENCE_MESSAGES.busy(id);
  try {
    const save = saveKept(git, scan, kept, card, change, {
      says: KEPT_EVIDENCE_MESSAGES,
      message: checksRecordedMessage(id),
      saved: KEPT_EVIDENCE_MESSAGES.savedInFeature(id),
      write: (file, text) => {
        committed = true;
        return writeAtomic(file, text);
      },
    });
    if ((await busyAs(save, "again")) === true) return true;
    if (!last) return "again";
  } catch (err) {
    // The feature has them: the folder couldn't be written, which another try does no better.
    if (committed) throw err;
    why = errorMessage(err);
  }
  log(`${KEPT_EVIDENCE_MESSAGES.folderOnly(id)} ${why}`);
  const next = change(card);
  if (next !== card) await writeAtomic(kept.file, serializeCard(next));
  return true;
}
