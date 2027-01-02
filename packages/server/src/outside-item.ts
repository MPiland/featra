/**
 * One item of what the Inbox says of a merge on GitHub (outside-merges.ts): how it is kept, and what of it is still so.
 * A folder that can't be read, or whose drive is away, isn't gone.
 */
import { stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  CANCELLED,
  CARDS_DIR,
  idFromFileName,
  isMerged,
  isRecord,
  MERGE_MESSAGES,
  normalizeOutsideItem,
  OUTSIDE_COPY,
  type OutsideItem,
} from "@featra/work-format";
import { folderMissing, isMissing, saysMissing } from "./folder-missing.ts";
import { gitDirOf } from "./git-dirs.ts";
import { REMOVE_NOTES, type MergeGit } from "./merge-git.ts";
import { isGone } from "./nested-repos.ts";
import { unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";
/** What a merge outside Featra left to say of a story, or a feature (BUG-113), whose folder and branch are these. */
export interface OutsideLeft {
  folder: string;
  branch: string;
  notes: string[];
  /** What the Inbox calls it, where that isn't a merge on GitHub (BUG-124). */
  kind?: string;
  /**
   * It isn't settled yet: it waits for what is unfinished in its folder, for the feature's, which is missing, or, with
   * `pr`, for its feature to have the work.
   */
  waits?: true;
  /** The PR that was merged into another branch than the one it was for, as the card has it (BUG-104, BUG-113). */
  pr?: string;
}

export interface Kept extends Omit<OutsideItem, "project">, OutsideLeft {
  /** Dismissed while it waits: the PR poller finds it again at each read, and it isn't shown again. */
  hidden?: true;
}

/** What `notes` says of a story that waits because of `why`. */
export const waitingNotes = (why: string) => [why, OUTSIDE_COPY.notYet];

function keptOf(raw: unknown): Kept[] {
  if (!isRecord(raw)) return [];
  const { folder, branch, waits, pr, hidden } = raw;
  const item = normalizeOutsideItem({ ...raw, project: folder });
  if (!item || typeof branch !== "string") return [];
  const { project, ...said } = item;
  const flags = {
    ...(waits === true ? { waits: true as const } : {}),
    ...(typeof pr === "string" ? { pr } : {}),
    ...(hidden === true ? { hidden: true as const } : {}),
  };
  return [{ ...said, folder: project, branch, ...flags }];
}

/** The items in the file: none when there is no file. One that isn't a list is a bad file, as one that isn't JSON is. */
export function itemsOf(raw: unknown): Kept[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("It isn't a list.");
  return raw.flatMap(keptOf);
}

/** Whether `folder` is gone: it isn't there, and the folder it was in is. */
async function folderGone(folder: string): Promise<boolean> {
  const missing = await stat(folder).then(() => false, isGone);
  return (
    missing &&
    (await stat(dirname(folder)).then(
      () => true,
      () => false,
    ))
  );
}

/** Whether nothing is left to commit in the folder of `item`, but its card; false while git can't tell (BUG-105). */
async function committed({ folder, story }: Kept, git: Pick<MergeGit, "uncommitted">): Promise<boolean> {
  if ((await gitDirOf(folder)) === null) return false;
  const isCard = (file: string) => file.startsWith(`${CARDS_DIR}/`) && idFromFileName(basename(file)) === story;
  return git.uncommitted(folder, "").then(
    (files) => files.every(isCard),
    () => false,
  );
}

/** Whether git here lists no remote branch `branch` any more: a fetch that prunes forgets one that GitHub deleted. */
async function unlisted(top: string, branch: string, { git }: Pick<MergeGit, "git">): Promise<boolean> {
  const listed = await git(top, ["for-each-ref", "--count=1", `refs/remotes/*/${branch}`]);
  return listed.code === 0 && listed.stdout.trim() === "";
}

/** `item` with what is still so of it, in a repository that has these; null when nothing is. */
export async function stillSo(
  item: Kept,
  { top, branches, trees, stories }: NonNullable<ReturnType<typeof seenOf>>,
  git: Pick<MergeGit, "uncommitted" | "git">,
): Promise<Kept | null> {
  const card = stories[item.story];
  if (item.waits && card?.cancelled) return null;
  if (item.pr !== undefined) return card?.merged || (card?.pr && card.pr !== item.pr) ? null : item;
  if (item.waits && item.notes.some((note) => saysMissing(note, item.folder))) {
    if (!isMissing(item.folder) || !trees.some((t) => t.path === item.folder)) return null;
    // Locked or unlocked since: the steps are others (BUG-144).
    const now = folderMissing(item.folder, top);
    return item.notes.includes(now) ? item : { ...item, notes: waitingNotes(now) };
  }
  const gone = await folderGone(item.folder);
  if (item.waits) {
    const why = gone ? null : await unfinishedRefusal(item.story, item.folder);
    if (why === MERGE_MESSAGES.folderUnread(item.story)) return item;
    return why === null ? null : { ...item, notes: waitingNotes(why) };
  }
  const unasked = REMOVE_NOTES.unasked(item.branch);
  const done = item.notes.includes(unasked) && (await unlisted(top, item.branch, git));
  const notes = item.notes.filter(
    (note) =>
      !(done && note === unasked) &&
      !(gone && note.includes(item.folder)) &&
      (note !== REMOVE_NOTES.branch(item.branch) || branches.includes(item.branch)),
  );
  const kept = notes.indexOf(REMOVE_NOTES.kept(item.folder));
  if (kept >= 0 && (await committed(item, git))) notes[kept] = REMOVE_NOTES.folder(item.folder);
  return notes.length ? { ...item, notes } : null;
}

/** What the items of a scanned project depend on: a change to it looks at them again. */
export function seenOf(scan: Scan | null) {
  if (!scan) return null;
  const { paths, trees, branches } = scan.collected.git;
  const stories: Record<string, { pr: string | null; merged: boolean; cancelled: boolean } | undefined> = {};
  for (const { card, ownerUnread } of scan.resolution.cards)
    if ((card.type === "story" || card.type === "feature") && !ownerUnread) {
      // The user can set a feature to Done by hand, which leaves no merge on its card (BUG-124).
      const merged = isMerged(card) || (card.type === "feature" && card.status === "done");
      stories[card.id] = { pr: card.pr, merged, cancelled: card.status === CANCELLED };
    }
  return { common: paths.common, top: paths.top, trees, branches: branches.map((b) => b.name), stories };
}
