/**
 * A merged story whose folder is still there (BUG-136): it is locked, in use or has files of the user's, so the merge
 * couldn't remove it. That folder's card is still the one shown and edited (ADR 0002), but it goes with the folder. So
 * what the user does to it is written to the branch the story merged into first, and then the same text in the folder.
 * Someone may have committed the card there since, so the two are joined (work-format's `mergeCards`): what only one of
 * them changed stays, and where both changed the same thing nothing is written, and the user is told what. Half
 * written, a retry finishes it from the branch's card, which has it already.
 */
import {
  CANCELLED,
  CARDS_DIR,
  clashText,
  type CardClash,
  commonCard,
  idFromFileName,
  handInOf,
  mergeCards,
  notBefore,
  parseCard,
  serializeCard,
  STAGE_NAME,
  withHandIn,
  type Card,
  type OwnedCard,
  type ProjectConfig,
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
  config: ProjectConfig;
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
  if (checkout !== null) needFolder(checkout, at.top);
  if (checkout !== null && (await git.uncommitted(checkout, "")).some((file) => isCard(file, id))) {
    throw new ApiError(says.edited(id));
  }
  return { ...at, path, text, config: scan.collected.config };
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

/** How the user goes on: a card cancelled in the feature is made the same by moves of the one they see, the rest by hand. */
function stepFor(here: Card, clashes: readonly CardClash[]): string {
  const cancelled = clashes.some((c) => c.what === STAGE_NAME && c.there === CANCELLED);
  if (!cancelled) return "Make both the same, then try again.";
  const rest = clashes.length > 1 ? ", make the rest the same" : "";
  return `Set this card to ${CANCELLED} and back to ${here.status}${rest}, then try again.`;
}

const clashed = (at: CardTip, here: Card, clashes: readonly CardClash[], says: TipMessages) =>
  new ApiError(`${clashText(here.id, at.branch, clashes)} ${says.undone} ${stepFor(here, clashes)}`);

/**
 * `here`, the card in the folder that outlived the merge, joined with the card at `at`, in the stage that makes. Throws,
 * with what `says` wasn't done and how to go on, when both changed the same thing.
 */
export async function joinCopies(git: MergeGit, at: CardTip, here: Card, says: TipMessages): Promise<Card> {
  const there = parseCard(at.text);
  const base = commonCard(here, await versionsOf(git, at.top, at.tip, here.id));
  const joined = mergeCards(base, here, there);
  if (joined.ok) return joined.card;
  throw clashed(at, here, joined.clashes, says);
}

/** `card`, as `joinCopies` made it, no earlier than `here` (BUG-149). Throws when it is in no stage of the project. */
export function keepStage(at: CardTip, card: Card, here: Card, says: TipMessages): Card {
  const kept = notBefore(card, here, at.config);
  if (kept === null) throw clashed(at, here, [{ what: STAGE_NAME, there: card.status }], says);
  return kept;
}

/** The two copies joined, as `joinCopies`, no earlier than the folder's. */
export const joinedCard = async (git: MergeGit, at: CardTip, here: Card, says: TipMessages): Promise<Card> =>
  keepStage(at, await joinCopies(git, at, here, says), here, says);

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

/** What `saveKept` writes: the commit's message, and what is said when only the commit could be made. */
export interface KeptSave {
  says: TipMessages;
  message: string;
  saved: string;
  write: (file: string, text: string) => Promise<void>;
}

/**
 * Writes `change` of `here`, the kept folder's card, joined with its copy on the branch, there first and then in the
 * folder. False when `change` answers null; "again" when the branch moved meanwhile.
 */
export async function saveKept(
  git: MergeGit,
  scan: Scan,
  { landed, file }: NonNullable<ReturnType<typeof keptAfterMerge>>,
  here: Card,
  change: (joined: Card) => Card | null,
  { says, message, saved, write }: KeptSave,
): Promise<boolean | "again"> {
  const at = await cardTip(git, scan, landed, says);
  const next = change(await joinedCard(git, at, here, says));
  if (next === null) return false;
  const text = serializeCard(next);
  const made = await git.commitCardOn(at.top, at.branch, { path: at.path, text, message }, { parent: at.tip });
  if (made !== "made" && made !== "same") return "again";
  if (text !== serializeCard(here)) await writeKept(file, text, saved, write);
  return true;
}

/**
 * Lists on the folder's card the knowledge that waits on `joined`, and what was written, before an action on it is
 * refused with `why`: the user then sees what there is to review, so the next try works (BUG-149).
 */
export async function listKept(
  file: string,
  here: Card,
  joined: Card,
  why: string,
  write: (file: string, text: string) => Promise<void>,
): Promise<ApiError> {
  const stored = handInOf(joined);
  if (stored) await writeKept(file, serializeCard(withHandIn(here, stored)), why, write);
  return new ApiError(why);
}
