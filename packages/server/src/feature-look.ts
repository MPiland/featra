/**
 * A feature in progress as ending it needs it (STORY-14, ADR 0037): its card read fresh from its owner copy, its branch
 * and the commit that branch is at, and the base branch it merges into. And how its card is written: where its branch
 * is checked out, to the file there, as every card edit is; where it isn't, as a commit made by plumbing onto the
 * commit the scan read (merge-git's `commitCardOn`), so no checkout is touched and nothing committed meanwhile is lost.
 */
import { readFile } from "node:fs/promises";
import { FEATURE_END_MESSAGES, serializeCard, type Card, type ProjectConfig } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { awayFor, fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import { commitFiles } from "./checkout-commit.ts";
import { onDisk, putBack, whyRefused } from "./checkout-files.ts";
import { CHECKOUT_MESSAGES, onBranchStill, readCheckout } from "./checkout-read.ts";
import { locationKey } from "./collect.ts";
import type { MergeGit } from "./merge-git.ts";
import { sameCard } from "./same-card.ts";
import type { Scan } from "./work-scan.ts";

export const LOOK_MESSAGES = {
  changed: "The card changed meanwhile. Try again.",
  left: "Another program changed the card's file meanwhile, so it was left as it is.",
} as const;

export interface FeatureLook {
  scan: Scan;
  config: ProjectConfig;
  card: Card;
  /** The card's path in its owner copy. */
  path: string;
  /** The checkout of its branch, or null when none has it. */
  root: string | null;
  branch: string;
  base: string;
  top: string;
  /** The commit its branch is at. */
  tip: string;
}

/** Feature `id` in `scan` with its branch, which it has while it is in progress; null otherwise. */
export async function lookAt(git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook | null> {
  const found = ownedIn(scan, id);
  if (!scan || !found || found.owned.card.type !== "feature" || found.owned.owner.kind !== "feature") return null;
  const { branch } = found.owned.owner;
  const top = scan.collected.paths.top;
  const tip = await git.commitOf(top, `refs/heads/${branch}`);
  if (!tip) return null;
  return {
    scan,
    config: scan.collected.config,
    card: found.owned.card,
    path: found.owned.path,
    root: found.root,
    branch,
    base: scan.collected.git.baseBranch,
    top,
    tip,
  };
}

/** Feature `id` in `scan` as `lookAt` has it; throws why there is none: its folder is missing, or it has no branch. */
export async function needLook(git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook> {
  const look = await lookAt(git, scan, id);
  if (!look) throw new ApiError(awayFor(scan, id) ?? FEATURE_END_MESSAGES.noBranch(id));
  return look;
}

/**
 * Feature `id` in `scan`, or one whose branch the base has in its history already but whose card there isn't Done:
 * GitHub merged its PR and the user pulled that merge before Featra settled it (STORY-70). Its card is then the base's,
 * and its branch isn't checked out. Null otherwise.
 */
export async function lookAtLanded(git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook | null> {
  const look = await lookAt(git, scan, id);
  if (look || !scan) return look;
  const found = ownedIn(scan, id);
  const feature = scan.collected.state.features[id];
  const card = found?.owned.card;
  if (!found || !feature?.merged || card?.type !== "feature" || card.status === "done") return null;
  if (found.owned.owner.kind !== "main") return null;
  const top = scan.collected.paths.top;
  const tip = await git.commitOf(top, `refs/heads/${feature.branch}`);
  if (!tip) return null;
  const base = scan.collected.git.baseBranch;
  return {
    scan,
    config: scan.collected.config,
    card,
    path: found.owned.path,
    root: null,
    branch: feature.branch,
    base,
    top,
    tip,
  };
}

/** Feature `id` as `lookAtLanded` has it; throws why there is none, as `needLook` does. */
export const needLanded = async (git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook> =>
  (scan && (await lookAtLanded(git, scan, id))) ?? needLook(git, scan, id);

/** Why a branch didn't take a card: it isn't where it was read any more, or local changes are in the way. */
export type WriteRefused = Record<"moved" | "busy", (branch: string) => string>;

/**
 * Writes `text` as the feature's card and commits it, with only that file in the commit, where its branch is checked
 * out too (ADR 0063). A record that must be on the feature's branch goes this way: its checks run on it, its merge has
 * it, the checkout has nothing in the way of switching to the base, and removing the checkout loses nothing. What is
 * committed is `text` itself, never what the file holds by then (BUG-99, ADR 0075). Throws `CommitRefused`, with the
 * card put back unless another program wrote it since, and the branch where it was, when it can't be. `refused` says why
 * the branch didn't take it.
 */
export async function commitFeature(
  git: MergeGit,
  look: FeatureLook,
  text: string,
  message: string,
  refused?: WriteRefused,
): Promise<void> {
  if (!look.root) return writeFeature(git, look, text, message, refused);
  const { root, path, branch, card } = look;
  const file = fileIn(root, path);
  let before = "";
  let wrote = false;
  try {
    before = await readFile(file, "utf8");
    if (!sameCard(before, serializeCard(card))) throw new ApiError(LOOK_MESSAGES.changed);
    const at = await readCheckout(git.git, root, branch, [{ path, text, was: before }]);
    // Reading the checkout took gits: it may have left the branch since, or the file may have changed.
    if (!(await onBranchStill(git.git, at))) throw new ApiError(CHECKOUT_MESSAGES.notOn(branch));
    const now = await onDisk(file);
    if (now !== before) throw new ApiError(now === null ? CHECKOUT_MESSAGES.deleted(path) : LOOK_MESSAGES.changed);
    wrote = true;
    await writeAtomic(file, text);
    const { stayed } = await commitFiles(git.git, at, message);
    // The commit is on its branch, which the checkout has left: Featra's edit doesn't go with it to the other branch.
    if (!stayed) await putBack(file, text, before);
  } catch (err) {
    const why = whyRefused(root, err);
    const back = !wrote || (await putBack(file, text, before));
    throw new CommitRefused(card.id, back ? why : `${why} ${LOOK_MESSAGES.left}`);
  }
}

/** Git refused to commit a feature's card where its branch is checked out; `said` is git's reason, as it printed it. */
export class CommitRefused extends ApiError {
  readonly said: string;
  constructor(id: string, said: string) {
    super(FEATURE_END_MESSAGES.notCommitted(id, said));
    this.said = said;
  }
}

/** Writes `text` as the feature's card, as `look` read it; throws, with nothing changed, when the branch can't take it. */
export async function writeFeature(
  git: MergeGit,
  look: FeatureLook,
  text: string,
  message: string,
  refused: WriteRefused = { moved: FEATURE_END_MESSAGES.moved, busy: FEATURE_END_MESSAGES.baseBusy },
): Promise<void> {
  if (look.root) return writeAtomic(fileIn(look.root, look.path), text);
  const owner = { kind: "feature" as const, branch: look.branch };
  const parent = look.scan.collected.heads.get(locationKey(owner)) ?? null;
  const done = await git.commitCardOn(look.top, look.branch, { path: look.path, text, message }, { parent });
  if (done === "missing") throw new ApiError(FEATURE_END_MESSAGES.noBranch(look.card.id));
  if (done === "busy") throw new ApiError(refused.busy(look.branch));
  if (done === "moved") throw new ApiError(refused.moved(look.branch));
}
