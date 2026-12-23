/**
 * Real holds on a folder, for the removals Windows refuses (BUG-90). There a real process has the folder as its working
 * folder, or a file open that nobody else may touch. Elsewhere a folder can always go, so the refusal comes from its
 * parent being read-only, which git reports in the same words; root isn't stopped by that (`CAN_HOLD`).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { chmod } from "node:fs/promises";
import { dirname } from "node:path";
import { runGit } from "../src/git-run.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";

export const WINDOWS = process.platform === "win32";
/** Whether a folder can be held here. */
export const CAN_HOLD = WINDOWS || process.getuid?.() !== 0;

type Release = () => Promise<void>;
let holds: Release[] = [];

/** Ends every hold; call it before the test's folders are removed. */
export async function releaseAll(): Promise<void> {
  for (const release of holds.splice(0)) await release();
}

/** A hold that ends once, by the test or by `releaseAll`. */
function ending(end: Release): Release {
  let ended: Promise<void> | null = null;
  const release = () => (ended ??= end());
  holds.push(release);
  return release;
}

/** Waits for `child` to say it holds what it should; it ends when its standard input does. */
async function heldBy(child: ChildProcess): Promise<Release> {
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  await new Promise((resolve, reject) => {
    child.stdout?.once("data", resolve);
    child.once("exit", () => reject(new Error("The process that holds it ended.")));
  });
  return ending(() => {
    child.stdin?.end();
    return exited;
  });
}

/** Keeps `folder` from being deleted, until the returned release. */
export async function holdFolder(folder: string): Promise<Release> {
  if (!WINDOWS) {
    const parent = dirname(folder);
    await chmod(parent, 0o555);
    return ending(() => chmod(parent, 0o755));
  }
  return heldBy(
    spawn(process.execPath, ["-e", "process.stdin.resume(); console.log('up')"], {
      cwd: folder,
      stdio: ["pipe", "pipe", "inherit"],
    }),
  );
}

/** Keeps `file` open so that nobody else may read, write or delete it, as some editors do (Windows only). */
export function holdFile(file: string): Promise<Release> {
  const open = `$f = [IO.File]::Open($env:HELD_FILE, 'Open', 'Read', 'None'); 'up'; [Console]::In.ReadToEnd()`;
  return heldBy(
    spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", open], {
      env: { ...process.env, HELD_FILE: file },
      stdio: ["pipe", "pipe", "inherit"],
    }),
  );
}

/** Whether `args` is git's removal of a worktree. */
export const isRemoval = (args: readonly string[]) => args[0] === "worktree" && args[1] === "remove";

/** The platform's git, which ends the hold once git has been refused the folder, as a program that was just closing. */
export function releasedOnceRefused(release: Release) {
  const refusals: string[] = [];
  const run: typeof runGit = async (command, root, args, options) => {
    const r = await runGit(command, root, args, options);
    if (isRemoval(args) && r.code !== 0) {
      refusals.push(r.stderr);
      await release();
    }
    return r;
  };
  return { run, refusals };
}

/** What the user is told of a story's folder that `holdFolder` still holds. */
export const heldNote = (folder: string) => (WINDOWS ? REMOVE_NOTES.inUse(folder) : REMOVE_NOTES.folder(folder));
