/**
 * What a folder changed, or a merge brought in, for the Changes pane (STORY-26, ADR 0078), from git (changes-git.ts) and
 * the files git doesn't track (changes-files.ts). Files are read as text to show, never through a link out.
 */
import {
  FOLDER_CHANGES_LIMITS,
  FOLDER_CHANGES_MESSAGES,
  gitPatch,
  isRecord,
  lineCount,
  MERGE_LOG_FORMAT,
  newFileHunks,
  parseRawNumstat,
  storyMergesIn,
  type ChangedFile,
  type ChangesScope,
  type DiffEntry,
  type FilePatch,
  type FolderChanges,
  type InnerRepos,
} from "@featra/work-format";
import { AT_ONCE, insideOf, isUntold, markOf, readNewFile } from "./changes-files.ts";
import { createChangesGit, exactly, LIST, PATCH, Unreadable, type Folder, type ReaderDeps } from "./changes-git.ts";
import type { ChangesTarget } from "./changes-target.ts";

type Merged = Extract<ChangesTarget, { kind: "merged" }>;

/** The new files' line counts already read, by path: a file is read again only once its mark differs. */
export type SeenFiles = Map<string, { mark: string; count: Pick<ChangedFile, "added" | "unshown"> }>;

const isTooMuch = (err: unknown) => isRecord(err) && err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Merged again after it was sent back: every round's lines count, as on the review screen. */
const sum = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

/** A file as git has it. */
const known = ({ path, status, added, removed, unread }: DiffEntry, mark: string): ChangedFile => {
  const unshown = unread ? "unread" : added === null ? "binary" : null;
  return { path, status, added, removed, unshown, mark };
};

async function countNew(dir: string, path: string) {
  const file = await readNewFile(dir, path);
  return file && { added: file.text === null ? null : lineCount(file.text), unshown: file.unshown };
}

/** What a file that git doesn't name is said to be: unchanged, unless its name can't be told. */
const unnamed = (path: string): FilePatch => ({ state: isUntold(path) ? "unread" : "none" });

const innerOf = (repos: string[]): { inner?: InnerRepos } =>
  repos.length === 0
    ? {}
    : { inner: { count: repos.length, paths: repos.toSorted().slice(0, FOLDER_CHANGES_LIMITS.inner) } };

/** The list, and its totals, which count `rest` too: the files past the limit. */
function listed(scope: ChangesScope, base: string, files: ChangedFile[], rest: DiffEntry[], uncounted = 0) {
  const total = { files: files.length + rest.length, added: 0, removed: 0, ...(uncounted > 0 ? { uncounted } : {}) };
  for (const f of [...files, ...rest]) {
    total.added += f.added ?? 0;
    total.removed += f.removed ?? 0;
  }
  return { state: "files", scope, base, files, total } as const;
}

export function createChangesReader(deps: ReaderDeps = {}) {
  const git = createChangesGit(deps);
  const { must, baseOf } = git;

  async function listFolder(target: Folder, seen: SeenFiles, signal?: AbortSignal): Promise<FolderChanges> {
    const { dir, from } = target;
    const base = await baseOf(target, signal);
    const inside = insideOf(dir);
    const [inGit, fresh] = await Promise.all([git.tracked(dir, base, inside, signal), git.untracked(dir, signal)]);
    const before = new Map(inGit.map((f) => [f.path, f]));
    const all = [
      ...inGit,
      ...[...fresh.files]
        .filter((path) => !before.has(path))
        .map((path): DiffEntry => ({ path, status: "added", added: null, removed: 0 })),
    ].toSorted(byPath);

    /** The file as it is now; null when it is gone, or is elsewhere behind a link. */
    async function now(f: DiffEntry): Promise<ChangedFile | null> {
      const was = before.get(f.path);
      const isNew = fresh.files.has(f.path) && (await inside(f.path));
      if (!isNew && !was) return null;
      const mark = await markOf(dir, f.path);
      if (!isNew) return known(f, mark);
      const last = seen.get(f.path);
      const count = last?.mark === mark ? last.count : await countNew(dir, f.path);
      if (!count) return was ? known(f, mark) : null;
      // One that can't be read is tried again next time.
      if (count.unshown !== "unread") seen.set(f.path, { mark, count });
      // One git was told to forget but that is still there: its old lines are gone, and what is there is new to git.
      return { path: f.path, status: was ? "modified" : "added", removed: f.removed, ...count, mark };
    }

    const files: ChangedFile[] = [];
    let at = 0;
    // Only what is listed is looked at on disk, however many there are.
    while (at < all.length && files.length < FOLDER_CHANGES_LIMITS.files) {
      signal?.throwIfAborted();
      const some = all.slice(at, at + Math.min(AT_ONCE, FOLDER_CHANGES_LIMITS.files - files.length));
      at += some.length;
      files.push(...(await Promise.all(some.map(now))).filter((f) => f !== null));
    }
    for (const path of seen.keys()) if (!fresh.files.has(path)) seen.delete(path);
    const rest = all.slice(at);
    const uncounted = rest.filter((f) => !before.has(f.path)).length;
    const scope: ChangesScope = from === null ? { kind: "project" } : { kind: "story", branch: from };
    return { ...listed(scope, base, files, rest, uncounted), ...innerOf(fresh.repos) };
  }

  /** The ranges a merged story came in with, oldest first: each merge of it, or the one commit its PR was squashed to. */
  async function rangesOf({ dir, into, feature, story }: Merged, signal?: AbortSignal): Promise<string[]> {
    const ref = `refs/heads/${into}`;
    const along = feature ? ["--first-parent"] : [];
    const merges = await must(dir, ["log", ...along, "--merges", `--format=${MERGE_LOG_FORMAT}`, ref], signal);
    const ranges = storyMergesIn(merges, story).map(([first, second]) => `${first}...${second}`);
    if (ranges.length > 0) return ranges.toReversed();
    const pr = /\/pull\/(\d+)$/.exec(story.pr ?? "")?.[1];
    if (pr !== undefined) {
      const mark = `(#${pr})`;
      const found = await must(dir, ["log", ...along, "-F", `--grep=${mark}`, "--format=%P%x1f%H%x1f%s", ref], signal);
      for (const line of found.split("\n")) {
        const [parents = "", commit = "", subject = ""] = line.split("\x1f");
        if (subject.endsWith(mark) && parents !== "" && !parents.includes(" ")) return [`${parents}..${commit}`];
      }
    }
    throw new Unreadable(FOLDER_CHANGES_MESSAGES.noMerge(into));
  }

  async function listMerged(target: Merged, signal?: AbortSignal): Promise<FolderChanges> {
    const ranges = await rangesOf(target, signal);
    const files = new Map<string, DiffEntry>();
    for (const range of ranges) {
      for (const f of parseRawNumstat(await must(target.dir, ["diff", ...LIST, range], signal))) {
        const before = files.get(f.path);
        files.set(f.path, {
          path: f.path,
          status: before?.status === "added" && f.status === "modified" ? "added" : f.status,
          added: sum(before?.added ?? null, f.added),
          removed: sum(before?.removed ?? null, f.removed),
        });
      }
    }
    const all = [...files.values()].toSorted(byPath);
    const shown = all.slice(0, FOLDER_CHANGES_LIMITS.files).map((f) => known(f, ""));
    const rest = all.slice(shown.length);
    return listed({ kind: "merged", branch: target.into }, ranges.join(" "), shown, rest);
  }

  async function folderFile(target: Folder, path: string, signal?: AbortSignal): Promise<FilePatch> {
    const { dir } = target;
    const only = exactly(path);
    const base = await baseOf(target, signal);
    const inside = insideOf(dir);
    // Git says whether it is a changed file of this folder: a path it doesn't name is never opened.
    const [inGit, fresh] = await Promise.all([
      git.tracked(dir, base, inside, signal, only),
      git.untracked(dir, signal, only),
    ]);
    const was = inGit.find((f) => f.path === path);
    const isNew = fresh.files.has(path);
    if (!was && !isNew) return unnamed(path);
    if (!(await inside(path))) return { state: "none" };
    if (was?.unread) return { state: "unread" };
    const patch = was ? await must(dir, ["diff-index", ...PATCH, "--relative", base, ...only], signal) : "";
    if (!isNew) return gitPatch([patch]);
    const file = await readNewFile(dir, path);
    if (file?.unshown) return { state: file.unshown };
    return gitPatch([patch], newFileHunks(file?.text ?? ""));
  }

  async function mergedFile(target: Merged, path: string, signal?: AbortSignal): Promise<FilePatch> {
    const patches: string[] = [];
    for (const range of await rangesOf(target, signal)) {
      const named = parseRawNumstat(await must(target.dir, ["diff", ...LIST, range, ...exactly(path)], signal));
      if (named.some((f) => f.path === path))
        patches.push(await must(target.dir, ["diff", ...PATCH, range, ...exactly(path)], signal));
    }
    return patches.length > 0 ? gitPatch(patches) : unnamed(path);
  }

  return {
    /** The files `target` changed; `seen` keeps what was read of the new ones between two reads of one watch. */
    async list(target: ChangesTarget, seen: SeenFiles = new Map(), signal?: AbortSignal): Promise<FolderChanges> {
      if (target.kind === "waiting") return { state: "waiting" };
      if (target.kind === "unreadable") return { state: "unreadable", reason: target.reason };
      try {
        return target.kind === "merged" ? await listMerged(target, signal) : await listFolder(target, seen, signal);
      } catch (err) {
        if (err instanceof Unreadable) return { state: "unreadable", reason: err.message };
        throw err;
      }
    },

    /** The changed lines of `path` in `target`; `Unreadable` when they can't be looked for, which isn't having none. */
    async file(target: ChangesTarget, path: string, signal?: AbortSignal): Promise<FilePatch> {
      if (target.kind === "waiting") throw new Unreadable(FOLDER_CHANGES_MESSAGES.noFolder);
      if (target.kind === "unreadable") throw new Unreadable(target.reason);
      try {
        return target.kind === "merged"
          ? await mergedFile(target, path, signal)
          : await folderFile(target, path, signal);
      } catch (err) {
        if (isTooMuch(err)) return { state: "large" };
        throw err;
      }
    },
  };
}

export type ChangesReader = ReturnType<typeof createChangesReader>;
