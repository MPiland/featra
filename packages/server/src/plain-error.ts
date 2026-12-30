/**
 * Why something failed, in plain words for the screen (BUG-103): which file or folder is in the way, and what to do
 * where that is known. The system's own text is kept as `detail` for the log. A git error Featra doesn't recognise
 * keeps git's words after a plain first sentence, so nothing is hidden.
 */
import { basename, dirname } from "node:path";
import { errorMessage, isRecord, type ServerMethod } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { TEMP_SUFFIX } from "./atomic-write.ts";
import { busyDetail, GitFailure } from "./git-run.ts";
import { withoutSignIns } from "./without-sign-ins.ts";

export const PLAIN = {
  /** Windows says EPERM both for a file another program has open and for a read-only one. */
  held: (path: string) =>
    `${path} can't be opened or changed. Another program may have it open, or it may be read-only. Check both, then try again.`,
  denied: (path: string) => `Featra isn't allowed to open or change ${path}. Check its permissions, then try again.`,
  /** Never says to delete it: Featra hasn't looked inside, and it may be the only copy of someone's work. */
  exists: (path: string) => `${path} already exists. Move or rename it, then try again.`,
  full: (path: string) => `There's no space left to write ${path}. Free some space, then try again.`,
  /** Node's failed writes don't say which file they were for. */
  fullDisk: "There's no space left on the disk. Free some space, then try again.",
  gone: (path: string) => `${path} isn't there any more.`,
  other: (path: string, said: string) => `Featra couldn't use ${path}. The system said: ${said}`,
  git: (said: string) => `Git couldn't do its part. It said: ${said}`,
  unknown: (said: string) => `Something went wrong. The system said: ${said}`,
  /** `action` as its button says it. It may have done some of its work, so this never says that nothing changed. */
  unfinished: (action: string, id: string) => `Couldn't finish ${action} for ${id}.`,
} as const;

export interface PlainError {
  message: string;
  /** What only the log needs: the system's own words, when `message` isn't them. */
  detail?: string;
}

/** The file a failed file operation was for: a rename's target, and a temporary file's folder, as the user knows no such file. */
function pathOf(err: Record<string, unknown>): string | null {
  const path = typeof err.dest === "string" ? err.dest : err.path;
  if (typeof path !== "string") return null;
  return basename(path).endsWith(TEMP_SUFFIX) ? dirname(path) : path;
}

function fileError(err: unknown, platform: NodeJS.Platform): string | null {
  if (!isRecord(err) || typeof err.code !== "string") return null;
  // A program that couldn't be started has a path too: the program's.
  if (typeof err.syscall !== "string" || err.syscall.startsWith("spawn")) return null;
  const path = pathOf(err);
  if (err.code === "ENOSPC") return path === null ? PLAIN.fullDisk : PLAIN.full(path);
  if (path === null) return null;
  if (err.code === "EBUSY" || (err.code === "EPERM" && platform === "win32")) return PLAIN.held(path);
  if (err.code === "EPERM" || err.code === "EACCES" || err.code === "EROFS") return PLAIN.denied(path);
  if (err.code === "EEXIST") return PLAIN.exists(path);
  if (err.code === "ENOENT") return PLAIN.gone(path);
  return PLAIN.other(path, errorMessage(err));
}

/** `git worktree add` on a folder that is there and not empty. Git's messages are translated: another language's is shown as git said it. */
const IN_THE_WAY = /^fatal: '(.+)' already exists\s*$/m;

function gitError(err: GitFailure): string {
  const said = err.run.stderr.trim();
  const path = IN_THE_WAY.exec(said)?.[1];
  return path === undefined ? PLAIN.git(said || `exit code ${err.run.code}`) : PLAIN.exists(path);
}

/** Whether `err` is the system's or JavaScript's, not one Featra worded, which is a plain `Error` with no code. */
const isUnknown = (err: unknown) =>
  !(err instanceof Error) || err.name !== "Error" || ("code" in err && typeof err.code === "string");

function worded(err: unknown, platform: NodeJS.Platform): PlainError {
  if (err instanceof ApiError) return { message: err.message, detail: err.detail };
  const raw = errorMessage(err);
  const busy = busyDetail(err);
  if (busy !== undefined) return { message: raw, detail: busy };
  const message = err instanceof GitFailure ? gitError(err) : fileError(err, platform);
  if (message !== null) return { message, detail: raw };
  return isUnknown(err) ? { message: PLAIN.unknown(raw), detail: raw } : { message: raw };
}

/**
 * `err` in plain words. A refusal Featra words itself is said as it is. Neither the screen nor the log gets a sign-in
 * that git or a hook printed (BUG-106).
 */
export function plainError(err: unknown, platform: NodeJS.Platform = process.platform): PlainError {
  const { message, detail } = worded(err, platform);
  return { message: withoutSignIns(message), detail: detail === undefined ? undefined : withoutSignIns(detail) };
}

/** What the log is told of `err`: the system's own words, else Featra's. */
export function loggedError(err: unknown): string {
  const { message, detail = message } = plainError(err);
  return detail;
}

/** The story actions, as their buttons say them. Start words its own failure (`SPAWN_MESSAGES.failed`). */
const ACTIONS: Partial<Record<ServerMethod, string>> = {
  "story.stop": "Stop",
  "story.resume": "Resume",
  "story.hold": "Hold",
  "story.accept": "Accept",
  "story.markDone": "Mark done anyway",
  "story.sendBack": "Send back",
  "story.merge": "Merge",
  "story.abandonCheck": "Abandon",
  "story.abandon": "Abandon",
};

/** What the user reads when `method` failed with `err`, which a story's action begins by naming itself and its story. */
export function failureOf(method: ServerMethod, params: unknown, err: unknown): string {
  const { message } = plainError(err);
  const action = ACTIONS[method];
  if (err instanceof ApiError || !action || !isRecord(params) || typeof params.id !== "string") return message;
  return `${PLAIN.unfinished(action, params.id)} ${message}`;
}
