/**
 * A worktree git still lists whose folder isn't there (BUG-102): the user deleted it, or its drive is away. Its branch
 * stays taken, so what needs it is refused, naming the folder and the two ways on. Featra never has git forget such a
 * worktree itself: a folder that comes back would then belong to nothing.
 */
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { ApiError } from "./api-error.ts";
import { namesRegistration } from "./git-run.ts";
import { FolderWait } from "./merge-route.ts";
import { isGone } from "./nested-repos.ts";
import { plainError } from "./plain-error.ts";

/** Characters a shell changes inside double quotes: PowerShell, whose quotes may be curly too, and a POSIX shell. */
const CHANGED_BY_POWERSHELL = /[$`"“”„]/;
const CHANGED_BY_SH = /[$`"\\!]/;

/**
 * `path` quoted for the shell of a terminal here, which then reads it unchanged (BUG-107): in double quotes, or in
 * single ones when it has a character that means something in double ones (`cmd.exe` has no single quotes).
 */
export function shellPath(path: string, platform = process.platform): string {
  const windows = platform === "win32";
  if (!(windows ? CHANGED_BY_POWERSHELL : CHANGED_BY_SH).test(path)) return `"${path}"`;
  return `'${windows ? path.replace(/['‘’‚‛]/g, "$&$&") : path.replaceAll("'", String.raw`'\''`)}'`;
}

/** The user's command that has git forget the worktree at `folder` once that is gone, for a terminal here. */
export const forgetFolder = (folder: string) => `git worktree remove ${shellPath(resolve(folder))}`;

/** What the user is told, whatever they asked for. */
export const folderMissing = (folder: string) =>
  `The folder ${resolve(folder)} is missing. Bring it back, or if it's gone for good, run: ${forgetFolder(folder)}`;

/** What an agent is told: not the command that has git forget the worktree, which is the user's to decide (BUG-102). */
const folderMissingAgent = (folder: string) =>
  `The folder ${resolve(folder)} is missing. Ask the user to bring it back.`;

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
    super(folderMissing(folder), folderMissingAgent(folder));
  }
}

/**
 * What an agent is told after git's words name a broken registration (BUG-111): it has a shell, and that registration may
 * be the only record of a worktree's staged work.
 */
const LEAVE_REGISTRATION = "Don't delete or repair it. Tell the user.";

/** `said`, which can hold git's own words, as an agent is told it. */
export const forAgent = (said: string): string =>
  namesRegistration(said) && !said.endsWith(LEAVE_REGISTRATION)
    ? `${said.replace(/[.!?]?\s*$/, ".")} ${LEAVE_REGISTRATION}`
    : said;

/** What an agent is told of `err`, else null when it is told the same as the user. */
export function agentWords(err: unknown): string | null {
  if (err instanceof FolderWait || (err instanceof ApiError && err.forAgent !== null)) return err.forAgent;
  const said = plainError(err).message;
  const words = forAgent(said);
  return words === said ? null : words;
}

/** Throws `err`, in the agent's words. */
export function inAgentWords(err: unknown): never {
  const words = agentWords(err);
  throw words === null ? err : new ApiError(words, plainError(err).detail);
}

/** Throws `FolderMissing` when `folder`, a worktree git lists, isn't there. */
export function needFolder(folder: string): void {
  if (isMissing(folder)) throw new FolderMissing(folder);
}
