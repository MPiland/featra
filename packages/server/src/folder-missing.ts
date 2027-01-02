/**
 * A worktree git still lists whose folder isn't there (BUG-102): the user deleted it, or its drive is away. Its branch
 * stays taken, so what needs it is refused, naming the folder and the two ways on. Featra never has git forget such a
 * worktree itself: a folder that comes back would then belong to nothing.
 */
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { ApiError } from "./api-error.ts";
import { lockedWorktree } from "./git-dirs.ts";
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

/** The user's command that does `what` to the worktree at `folder`, for a terminal here. */
const worktreeCommand = (what: "unlock" | "remove", folder: string) =>
  `git worktree ${what} ${shellPath(resolve(folder))}`;

/** How each message on `folder` starts. */
const missing = (folder: string) => `The folder ${resolve(folder)} is missing.`;

/**
 * What the user is told, whatever they asked for: the command that has git forget the worktree once its folder is gone.
 * Git refuses it for one somebody locked in `repo`, a checkout of the repository, so that says to unlock it first
 * (BUG-144): as two commands, since no way to join them works in each shell a terminal here may have.
 */
export function folderMissing(folder: string, repo: string): string {
  const unlock = lockedWorktree(repo, folder) ? `${worktreeCommand("unlock", folder)}, then run: ` : "";
  return `${missing(folder)} Bring it back, or if it's gone for good, run: ${unlock}${worktreeCommand("remove", folder)}`;
}

/** Whether `note` is what the user was told of `folder`, locked or not at the time. */
export const saysMissing = (note: string, folder: string): boolean => note.startsWith(missing(folder));

/** What an agent is told: not the command that has git forget the worktree, which is the user's to decide (BUG-102). */
const folderMissingAgent = (folder: string) => `${missing(folder)} Ask the user to bring it back.`;

/** Whether `folder` isn't there. One that only can't be read is: the message's command would have git forget it. */
export function isMissing(folder: string): boolean {
  try {
    statSync(folder);
    return false;
  } catch (err) {
    return isGone(err);
  }
}

/**
 * The wait for `folder`, which is there but lacks files its last commit has, as an emptied one or a sparse checkout does
 * (BUG-142, BUG-157); `path` is one of them.
 */
export function filesMissing(folder: string, path: string): FolderWait {
  const lost = `The folder ${resolve(folder)} is missing files from its last commit`;
  const files = `${lost}, such as ${path}.`;
  return new FolderWait(`${files} Put them back.`, `${files} Ask the user to put them back.`, `${lost}. Trying again.`);
}

/** A write or merge that needs that folder: it waits for it. */
export class FolderMissing extends FolderWait {
  /** `folder` is a worktree of the repository that `repo` is a checkout of. */
  constructor(folder: string, repo: string) {
    super(folderMissing(folder, repo), folderMissingAgent(folder));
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

/** Throws `FolderMissing` when `folder`, a worktree git lists for the checkout `repo`, isn't there. */
export function needFolder(folder: string, repo: string): void {
  if (isMissing(folder)) throw new FolderMissing(folder, repo);
}
