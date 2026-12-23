/**
 * What a removal that failed halfway left of a folder (BUG-90), and deleting that and nothing else. The folder is
 * nobody's by then, so someone may already be putting something new in it: another worktree, a repository, a file.
 *
 * What was left is listed once, and each entry is looked at again right before it is deleted. Only what is as it was
 * listed goes, and a folder only once it is empty. Two gaps stay, which no file system closes: a file rewritten in the
 * moment between that last look and its deletion, and one put there before the listing whose dates are older than the
 * removal (a copy that keeps them).
 */
import { lstat, readdir, readlink, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@featra/work-format";

interface Entry {
  dir: boolean;
  /** What tells this entry from another one, or from itself rewritten in place. */
  mark: string;
  /** When it was made or last written, whichever is later, in ms. */
  at: number;
}

/** Everything in a folder and the folder itself, by path, each folder before what is in it. */
export type Listing = ReadonlyMap<string, Entry>;

const codeOf = (err: unknown) => (isRecord(err) ? err.code : undefined);

/** `path` as it is now, never what a link leads to; null when it isn't there. */
async function look(path: string): Promise<Entry | null> {
  try {
    const s = await lstat(path, { bigint: true });
    const dir = s.isDirectory();
    const link = s.isSymbolicLink() ? await readlink(path) : "";
    // A folder's own times change as what is in it goes, so it is known by its identity alone.
    const rest = dir ? [] : [s.size, s.mtimeNs, s.ctimeNs, link];
    const at = Number(s.birthtimeMs > s.mtimeMs ? s.birthtimeMs : s.mtimeMs);
    return { dir, mark: [dir, s.dev, s.ino, ...rest].join(" "), at };
  } catch (err) {
    if (codeOf(err) === "ENOENT") return null;
    throw err;
  }
}

/** A file's mark, to know later that it is still that file, unchanged; null when it isn't there or can't be read. */
export const markOf = (path: string): Promise<string | null> =>
  look(path).then(
    (e) => e?.mark ?? null,
    () => null,
  );

/** Everything at `folder`, which may be gone; links aren't followed. Null when it can't all be read. */
export async function listing(folder: string): Promise<Listing | null> {
  const found = new Map<string, Entry>();
  const visit = async (path: string): Promise<void> => {
    const entry = await look(path);
    if (!entry) return;
    found.set(path, entry);
    if (!entry.dir) return;
    const names = await readdir(path).catch((err: unknown) => {
      if (codeOf(err) === "ENOENT") return [];
      throw err;
    });
    for (const name of names) await visit(join(path, name));
  };
  return visit(folder).then(
    () => found,
    () => null,
  );
}

/** Whether everything in `now` was in `before`, unchanged. */
export const onlyFrom = (now: Listing, before: Listing): boolean =>
  [...now].every(([path, entry]) => before.get(path)?.mark === entry.mark);

/** Whether a file or link in `list` was made or written since `since` (ms); a folder alone holds nobody's work. */
export const anySince = (list: Listing, since: number): boolean =>
  [...list.values()].some((e) => !e.dir && e.at >= since);

/**
 * Deletes what is in `list`, the deepest first; whether the system said that something in it is in use. An entry that
 * changed since stays, and so do the folders it is in. Links go, what they lead to stays.
 */
export async function deleteListed(list: Listing): Promise<{ busy: boolean }> {
  let busy = false;
  for (const [path, entry] of [...list].toReversed()) {
    try {
      if ((await look(path))?.mark !== entry.mark) continue;
      await (entry.dir ? rmdir(path) : unlink(path));
    } catch (err) {
      busy ||= codeOf(err) === "EBUSY";
    }
  }
  return { busy };
}
