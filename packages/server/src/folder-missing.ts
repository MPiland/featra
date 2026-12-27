/**
 * A worktree git still lists whose folder isn't there (BUG-102): the user deleted it, or its drive is away. Its branch
 * stays taken, so what needs it is refused, naming the folder and the two ways on. Featra never has git forget such a
 * worktree itself: a folder that comes back would then belong to nothing.
 */
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { FolderWait } from "./merge-route.ts";
import { isGone } from "./nested-repos.ts";

/** What the user is told, whatever they asked for. */
export const folderMissing = (folder: string) => {
  const path = resolve(folder);
  return `The folder ${path} is missing. Bring it back, or if it's gone for good, run: git worktree remove "${path}"`;
};

/** Whether `folder` isn't there. One that only can't be read is: the message's command would have git forget it. */
export function isMissing(folder: string): boolean {
  try {
    statSync(folder);
    return false;
  } catch (err) {
    return isGone(err);
  }
}

/** A write or merge that needs that folder: it waits for it. */
export class FolderMissing extends FolderWait {
  constructor(folder: string) {
    super(folderMissing(folder));
  }
}

/** Throws `FolderMissing` when `folder`, a worktree git lists, isn't there. */
export function needFolder(folder: string): void {
  if (isMissing(folder)) throw new FolderMissing(folder);
}
