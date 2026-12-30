/**
 * A merged story whose folder is still there (BUG-136): it is locked, in use or has files of the user's, so the merge
 * couldn't remove it. That folder's card is still the one shown and edited (ADR 0002), but it goes with the folder. So
 * what the user does to it is written to the branch the story merged into first, and then the same text in the folder.
 * Someone may have committed the card there since, so the two are joined (work-format's `mergeCards`): what only one of
 * them changed stays, and where both changed the same thing nothing is written, and the user is told what. Half
 * written, a retry finishes it from the branch's card, which has it already.
 */
import {
  CARDS_DIR,
  clashText,
  commonCard,
  idFromFileName,
  mergeCards,
  parseCard,
  type Card,
  type OwnedCard,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, type ownedIn } from "./owned-card.ts";
import { needFolder } from "./folder-missing.ts";
import { branchTip, landedOf, type BranchTip } from "./knowledge-branch.ts";
import type { MergeGit } from "./merge-git.ts";
import { plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";

/** The card of `found` on the branch it merged into, and its file in the folder that outlived the merge; null without one. */
export function keptAfterMerge({ owned, root }: NonNullable<ReturnType<typeof ownedIn>>) {
  const landed = landedOf(owned);
  return root !== null && landed !== null && landed !== owned ? { landed, file: fileIn(root, owned.path) } : null;
}

/** What the user is told when the card can't be written on its branch; each says that nothing was. */
export interface TipMessages {
  noBranch: (branch: string) => string;
  noCard: (id: string, branch: string) => string;
  edited: (id: string) => string;
  /** What wasn't done, as a sentence. */
  undone: string;
}

/** A branch's tip with the card there: its file, whose name may be another than the folder's, and its text. */
export interface CardTip extends BranchTip {
  path: string;
  text: string;
}

const isCard = (path: string, id: string) =>
  path.startsWith(`${CARDS_DIR}/`) && idFromFileName(path.slice(CARDS_DIR.length + 1)) === id;

/**
 * The tip of the branch of `owned`, to commit its card on. Throws when that branch or the card there is gone, or where it
 * is checked out: the folder is missing, or the card has changes not committed, which a commit would lose or git refuse.
 */
export async function cardTip(git: MergeGit, scan: Scan, owned: OwnedCard, says: TipMessages): Promise<CardTip> {
  const { id } = owned.card;
  const at = await branchTip(git, scan, owned, says.noBranch);
  const names = (await at.copy.list(CARDS_DIR)).map((name) => `${CARDS_DIR}/${name}`);
  const path = names.includes(owned.path) ? owned.path : names.find((name) => isCard(name, id));
  const text = path === undefined ? null : await at.copy.read(path);
  if (path === undefined || text === null) throw new ApiError(says.noCard(id, at.branch));
  const checkout = await git.checkoutOf(at.top, at.branch);
  if (checkout !== null) needFolder(checkout);
  if (checkout !== null && (await git.uncommitted(checkout, "")).some((file) => isCard(file, id))) {
    throw new ApiError(says.edited(id));
  }
  return { ...at, path, text };
}

/** Card `id` as each commit up to `tip` that changed it has it, oldest first, whatever its file was called. */
async function versionsOf(git: MergeGit, top: string, tip: string, id: string): Promise<Card[]> {
  // Each merge beside each of its parents: the commit that settled a merge may be on either side of a later one.
  const args = ["log", "--topo-order", "--reverse", "--full-history", "-m", "--no-renames", "--diff-filter=d"];
  const files = `:(glob)${CARDS_DIR}/${id}*.md`;
  const listed = await git.must(top, [...args, "--name-only", "-z", "--format=%x01%H", tip, "--", files]);
  const seen = new Set<string>();
  for (const entry of listed.stdout.split("\x01")) {
    const [commit = "", ...paths] = entry.split("\0").map((part) => part.trim());
    for (const path of paths) if (isCard(path, id)) seen.add(`${commit}:${path}`);
  }
  const versions: Card[] = [];
  for (const at of seen) {
    const shown = await git.git(top, ["show", at]);
    if (shown.code !== 0) continue;
    try {
      versions.push(parseCard(shown.stdout));
    } catch {
      // A version that isn't a card is no version of it.
    }
  }
  return versions;
}

/**
 * `here`, the card in the folder that outlived the merge, joined with the card at `at`. Throws, with what `says` wasn't
 * done and how to go on, when both changed the same thing.
 */
export async function joinedCard(git: MergeGit, at: CardTip, here: Card, says: TipMessages): Promise<Card> {
  const there = parseCard(at.text);
  const base = commonCard(here, await versionsOf(git, at.top, at.tip, here.id));
  const joined = mergeCards(base, here, there);
  if (joined.ok) return joined.card;
  throw new ApiError(
    `${clashText(here.id, at.branch, joined.clashes)} ${says.undone} Make both the same, then try again.`,
  );
}

/** Writes the kept folder's card as its branch now has it; when it can't be, says what is `saved` before why. */
export async function writeKept(
  file: string,
  text: string,
  saved: string,
  write: (file: string, text: string) => Promise<void>,
): Promise<void> {
  try {
    await write(file, text);
  } catch (err) {
    const { message, detail } = plainError(err);
    throw new ApiError(`${saved} ${message}`, detail);
  }
}
