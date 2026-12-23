/**
 * What a removal that failed halfway left of a folder (BUG-90), and deleting that and nothing else. The folder is
 * nobody's by then, so someone may already be putting something new in it: another worktree, a repository, a file.
 *
 * What was left is listed once, and each entry is looked at again right before it is deleted. Only what is as it was
 * listed goes, and a folder only once it is empty. Two gaps of milliseconds stay: a file rewritten between that last
 * look and its deletion, and one with old dates moved in between git's failure and the listing. The second could be
 * seen by when its record changed, but so do the records of read-only files that git tried to delete: they would stay.
 */
import { lstat, readdir, readlink, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@featra/work-format";

interface Entry {
  dir: boolean;
  /** What tells this entry from another one, or from itself rewritten in place. */
  mark: string;
  /** When its record last changed (ctime), which can't be put back; null for a folder. */
  changed: bigint | null;
  /** Whether the file has other names (hard links), as pnpm gives those it installs. */
  linked: boolean;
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
    const rest = dir ? [] : [s.size, s.mtimeNs, link];
    const at = Number(s.birthtimeMs > s.mtimeMs ? s.birthtimeMs : s.mtimeMs);
    const mark = [dir, s.dev, s.ino, ...rest].join(" ");
    return { dir, mark, changed: dir ? null : s.ctimeNs, linked: !dir && s.nlink > 1n, at };
  } catch (err) {
    if (codeOf(err) === "ENOENT") return null;
    throw err;
  }
}

/** `path` as it is now, to know later that it is still that; null when it isn't there or can't be read. */
export const entryAt = (path: string): Promise<Entry | null> => look(path).catch(() => null);

/**
 * Whether `now` is still what `before` was. Deleting one name of a file changes the record of its others, so for a file
 * that had several when it was listed, that isn't compared. Such a file rewritten in place, with the same size and its
 * date put back, isn't noticed; any other change to it is.
 */
export const same = (now: Entry | null | undefined, before: Entry | null | undefined): boolean =>
  !!now && !!before && now.mark === before.mark && (before.linked || now.changed === before.changed);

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
  [...now].every(([path, entry]) => same(entry, before.get(path)));

/** Whether a file or link in `list` was made or written since `since` (ms); a folder alone holds nobody's work. */
export const anySince = (list: Listing, since: number): boolean =>
  [...list.values()].some((e) => !e.dir && e.at >= since);

/**
 * Deletes what is still there of `list`, the deepest first; whether the system said that something in it is in use. An
 * entry that changed since stays, and so do the folders it is in. Links go, what they lead to stays.
 */
export async function deleteListed(list: Listing): Promise<{ busy: boolean }> {
  let busy = false;
  for (const [path, entry] of [...list].toReversed()) {
    try {
      if (!same(await look(path), entry)) continue;
      await (entry.dir ? rmdir(path) : unlink(path));
    } catch (err) {
      busy ||= codeOf(err) === "EBUSY";
    }
  }
  return { busy };
}
