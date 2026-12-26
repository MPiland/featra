/**
 * A story whose own folder is in the middle of something git hasn't finished (BUG-98): it isn't merged until that is
 * done, as the user decided, and abandoning it shows what the folder has first. During a rebase, or a search through
 * the commits, git has taken the folder off the story's branch, so the scan has it as nobody's (`branchStateOf`): the
 * branch is then read from git's own files.
 */
import { branchStateOf, mergeRefusal, MERGE_MESSAGES } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import { cardBranchesOf } from "./collect.ts";
import { gitDirOf } from "./git-dirs.ts";
import { MergeWait } from "./merge-route.ts";
import { branchIn, REBASED, SEARCHED, searchingIn, unfinishedIn } from "./unfinished.ts";
import type { Scan } from "./work-scan.ts";

/** Why story `id`, whose folder is `folder`, waits to be merged: something isn't finished there, or can't be read. */
export async function unfinishedRefusal(id: string, folder: string): Promise<string | null> {
  const gitDir = await gitDirOf(folder);
  if (gitDir === null) return MERGE_MESSAGES.folderUnread(id);
  try {
    if ((await unfinishedIn(gitDir)) !== null) return MERGE_MESSAGES.unfinished(id);
    return (await searchingIn(gitDir)) ? MERGE_MESSAGES.searching(id) : null;
  } catch {
    return MERGE_MESSAGES.folderUnread(id);
  }
}

/**
 * A merge that waits for that. It isn't the story's own refusal (`StoryRefusal`): one would stand until another commit,
 * and a merge that is cancelled makes none.
 */
export class FolderWait extends MergeWait {}

/** The folders git has taken off their story's branch until something is finished, with that branch, by story. */
export async function foldersOffBranch(scan: Scan): Promise<Record<string, { path: string; branch: string }>> {
  const { config, copies, git } = scan.collected;
  const off: { path: string; branch: string }[] = [];
  for (const { path, branch } of git.trees) {
    const gitDir = branch === null ? await gitDirOf(path) : null;
    const held = gitDir && (await branchIn(gitDir, [...REBASED, SEARCHED]));
    if (held) off.push({ path, branch: held });
  }
  const cardBranches = cardBranchesOf(copies);
  return branchStateOf({ baseBranch: config.baseBranch, worktrees: off, branches: [], cardBranches }).worktrees;
}

/** Story `id`'s, of those; null when it has none. */
export async function folderOffBranch(scan: Scan, id: string): Promise<{ path: string; branch: string } | null> {
  const folder = (await foldersOffBranch(scan))[id];
  return folder ? { path: folder.path, branch: folder.branch } : null;
}

/**
 * `mergeRefusal` for story `id` as `scan` has it; a merge that waits (`FolderWait`) when its folder is only off its
 * branch for now.
 */
export async function storyMergeRefusal(scan: Scan, id: string): Promise<ApiError | null> {
  const found = ownedIn(scan, id);
  const refusal = mergeRefusal(found?.owned, id, scan.collected.config, found?.root != null);
  if (refusal === null) return null;
  const folder = refusal === MERGE_MESSAGES.noWorktree(id) ? await folderOffBranch(scan, id) : null;
  const unfinished = folder && (await unfinishedRefusal(id, folder.path));
  return unfinished ? new FolderWait(unfinished) : new ApiError(refusal);
}
