/**
 * The files of a folder, looked at on disk for the Changes pane (STORY-26). An agent made them, so they are never
 * followed out of the folder: a link shows where it points, as git shows one, and only a plain file is opened.
 */
import { constants } from "node:fs";
import { lstat, open, readlink, realpath } from "node:fs/promises";
import { isAbsolute, join, posix, relative } from "node:path";
import { FOLDER_CHANGES_LIMITS, looksBinary, type Unshown } from "@featra/work-format";
import { isThere } from "./git-dirs.ts";
import { isGone } from "./nested-repos.ts";

/** A new file's text, or why it isn't shown. */
export type NewFile = { text: string; unshown: null } | { text: null; unshown: Unshown };

const shown = (text: string): NewFile => ({ text, unshown: null });
const unshown = (why: Unshown): NewFile => ({ text: null, unshown: why });

/** How many files are looked at on disk at once. */
export const AT_ONCE = 16;

/** What tells one state of a file from the next without reading it; empty when it is gone. */
export const markOf = (dir: string, path: string): Promise<string> =>
  lstat(join(dir, path)).then(
    (s) => `${s.mtimeMs}:${s.size}`,
    () => "",
  );

/**
 * Whether git's name for a file isn't the file's own: one that isn't UTF-8 has U+FFFD for what can't be told, so
 * nothing on disk or in git can be found by it.
 */
export const isUntold = (path: string): boolean => path.includes("\ufffd");

/** Whether the folder of the file at a path really is the one asked about, or in it. */
export type Inside = (path: string) => Promise<boolean>;

/**
 * `Inside` for `dir`, whatever links a path goes through. Git for Windows walks into a junction as into any folder, so
 * what it names can be elsewhere. Each folder is looked at once: nothing in one that is elsewhere is inside.
 */
export function insideOf(dir: string): Inside {
  const root = realpath(dir).catch(() => null);
  const known = new Map<string, Promise<boolean>>();
  const look = async (folder: string): Promise<boolean> => {
    const parent = posix.dirname(folder);
    // A path from a root of the disk isn't one of this folder's.
    if (parent === folder || !(await stays(parent))) return false;
    const at = join(dir, folder);
    const [top, real] = await Promise.all([
      root,
      realpath(at).catch(async (err: unknown) => (isGone(err) && !(await isThere(at)) ? undefined : null)),
    ]);
    // Deleted, so there is nothing to follow. A link to nothing is still there, and leads who knows where.
    if (real === undefined) return true;
    if (top === null || real === null) return false;
    const way = relative(top, real);
    return way === "" || (!isAbsolute(way) && way.split(/[\\/]/)[0] !== "..");
  };
  function stays(folder: string): Promise<boolean> {
    let told = known.get(folder);
    if (!told) {
      told = folder === "." ? root.then((top) => top !== null) : look(folder);
      known.set(folder, told);
    }
    return told;
  }
  return (path) => stays(posix.dirname(path));
}

/** The file git doesn't track at `path` in `dir`, which is inside it. Null when it is gone since git named it. */
export async function readNewFile(dir: string, path: string): Promise<NewFile | null> {
  const file = join(dir, path);
  try {
    const at = await lstat(file);
    if (at.isSymbolicLink()) return shown(await readlink(file));
    if (!at.isFile()) return unshown("unread");
    if (at.size > FOLDER_CHANGES_LIMITS.file) return unshown("large");
    // Refused if it became a link since; Windows has no such flag, and needs a permission to make one.
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const bytes = await handle.readFile();
      return looksBinary(bytes) ? unshown("binary") : shown(bytes.toString("utf8"));
    } finally {
      await handle.close();
    }
  } catch (err) {
    return isGone(err) && !isUntold(path) ? null : unshown("unread");
  }
}

/** Whether the plain file at `path` in `dir` is there and can't be read: held by another program, or not the user's. */
async function isHeld(dir: string, path: string): Promise<boolean> {
  const file = join(dir, path);
  try {
    if (!(await lstat(file)).isFile()) return false;
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      await handle.read(Buffer.alloc(1), 0, 1, 0);
      return false;
    } finally {
      await handle.close();
    }
  } catch (err) {
    return !isGone(err);
  }
}

/** Those of `paths`, all in `dir`, that can't be read now. */
export async function heldAmong(
  dir: string,
  paths: readonly string[],
  inside: Inside,
  signal?: AbortSignal,
): Promise<string[]> {
  const held: string[] = [];
  for (let i = 0; i < paths.length; i += AT_ONCE) {
    signal?.throwIfAborted();
    const some = paths.slice(i, i + AT_ONCE);
    const told = await Promise.all(some.map(async (path) => (await inside(path)) && (await isHeld(dir, path))));
    held.push(...some.filter((_, n) => told[n]));
  }
  return held;
}
