/**
 * What a repository has recorded as received from a remote (BUG-93): the only evidence, without the network, that a
 * commit in it exists somewhere else. A remote counts only when it stays: one over the network, or a folder outside
 * what is about to go. Everything the user can also write is left out: branches, tags, notes and a mirror's refs hold
 * commits made here as well as fetched ones, and a local fetch writes `FETCH_HEAD` too.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A repository's settings, as `git config --list` gives them: each key with its value, in order. */
export type Config = readonly (readonly [key: string, value: string])[];

/** What a remote has, as `git rev-list --not` takes it: refs by pattern, and commits. */
export interface Received {
  globs: string[];
  commits: string[];
}

const REMOTE = /^remote\.([\s\S]+)\.(url|pushurl|fetch)$/;
/** `url.<base>.insteadof` makes git use another place than a remote's URL says. */
const REWRITE = /^url\.([\s\S]*)\.(?:insteadof|pushinsteadof)$/;
const NETWORK = /^(?:https?|ssh|git|git\+ssh|ssh\+git):\/\//i;
/** `[user@]host:path`, as ssh takes it; `C:\` and `C:/` are folders. */
const SCP = /^(?![a-z]:)[^/\\:]+:(?![:/]{2}|:)/i;

/** The folder a URL names; null when it isn't one, or can't be told. */
function folderOf(url: string): string | null {
  if (isAbsolute(url)) return url;
  try {
    return /^file:/i.test(url) ? fileURLToPath(url) : null;
  } catch {
    return null;
  }
}

/** Whether what is at `url` is still there once the folders that go are gone. */
async function stays(url: string, goes: (path: string) => boolean): Promise<boolean> {
  if (NETWORK.test(url) || SCP.test(url)) return true;
  const folder = folderOf(url);
  const at = folder && (await realpath(folder).catch(() => null));
  return at !== null && !goes(at);
}

/** A URL as git writes it in its own records: with no user or password, `.git` or slash at its end. */
const plain = (url: string) =>
  url
    .replace(/^([a-z+]+:\/\/)?[^/@]*@/i, "$1")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");

const lines = (text: string) => text.split(/\r?\n/).filter(Boolean);
const read = (file: string) => readFile(file, "utf8").catch(() => "");

/** What a repository's log says of the clone that made it: the commit it checked out, when, and from where. */
interface Clone {
  head: string;
  at: number;
  url: string;
}

/** Null for a repository that wasn't cloned, or whose log doesn't say: a bare one keeps none. */
async function cloneOf(gitDir: string): Promise<Clone | null> {
  const [, head, at, url] =
    /^0+ ([0-9a-f]{40,64}) .* (\d+) [+-]\d{4}\tclone: from (.+)$/.exec(
      lines(await read(join(gitDir, "logs", "HEAD")))[0] ?? "",
    ) ?? [];
  return head && url ? { head, at: Number(at), url } : null;
}

/**
 * The commits a `clone` got: the one it checked out, and its tags, which can be on no branch. A tag doesn't say where
 * it came from, but a clone writes its tags in one file, `packed-refs`, and a tag made since goes elsewhere until git
 * packs them again: they count only while that file is as old as the clone.
 */
async function cloned(gitDir: string, { head, at }: Clone): Promise<string[]> {
  const file = join(gitDir, "packed-refs");
  const written = await stat(file).catch(() => null);
  if (!written || Math.floor(written.mtimeMs / 1000) > at) return [head];
  const tags = lines(await read(file)).filter((line) => line.includes(" refs/tags/"));
  return [head, ...tags.map((line) => line.split(" ")[0] ?? "")];
}

/** The commits the last fetch got from one of `from`: a submodule's is often on no branch it has. */
async function lastFetched(gitDir: string, from: ReadonlySet<string>): Promise<string[]> {
  return lines(await read(join(gitDir, "FETCH_HEAD"))).flatMap((line) => {
    const [commit = "", , what = ""] = line.split("\t");
    const url = plain(what.slice(what.lastIndexOf(" of ") + (what.includes(" of ") ? " of ".length : 1)));
    return from.has(url) ? [commit] : [];
  });
}

/** What a ref pattern starts and ends with; a whole name is both. Windows keeps refs in files, whatever their case. */
const ends = (ref: string) => {
  const [start = "", end = start] = ref.toLowerCase().split("*");
  return { start, end };
};
/** Whether the ref patterns `one` and `other` can match the same ref; true too for some that can't. */
function meet(one: string, other: string): boolean {
  const [a, b] = [ends(one), ends(other)];
  return (
    (a.start.startsWith(b.start) || b.start.startsWith(a.start)) && (a.end.endsWith(b.end) || b.end.endsWith(a.end))
  );
}

/**
 * What the repository at `gitDir` got from remotes that stay; `goes` says whether a folder goes. Its refs don't say
 * which place wrote them, only its settings do, and those change (BUG-98):
 *
 * - A clone of a folder that doesn't stay keeps that folder's refs when its URL is changed, so none of them count.
 * - Refs that a remote that doesn't stay writes too don't count.
 */
export async function received(gitDir: string, config: Config, goes: (path: string) => boolean): Promise<Received> {
  const remotes = new Map<string, { urls: string[]; refs: string[] }>();
  for (const [key, value] of config) {
    const base = REWRITE.exec(key)?.[1];
    if (base !== undefined && !(await stays(base, goes))) return { globs: [], commits: [] };
    const [, name, what] = REMOTE.exec(key) ?? [];
    if (name === undefined) continue;
    const remote = remotes.get(name) ?? { urls: [], refs: [] };
    remotes.set(name, remote);
    if (what === "fetch") remote.refs.push(value.split(":")[1] ?? "");
    else remote.urls.push(value);
  }
  const tracking: string[] = [];
  const doubtful: string[] = [];
  const from = new Set<string>();
  for (const { urls, refs } of remotes.values()) {
    // A push writes its refs too, so where it pushes has to stay as well.
    const staying = await Promise.all(urls.map((url) => stays(url, goes)));
    if (urls.length === 0 || staying.includes(false)) {
      doubtful.push(...refs.filter(Boolean));
      continue;
    }
    tracking.push(...refs.filter((ref) => ref.startsWith("refs/remotes/")));
    for (const url of urls) from.add(plain(url));
  }
  if (from.size === 0) return { globs: [], commits: [] };
  const clone = await cloneOf(gitDir);
  const believed =
    clone && !(await stays(clone.url, goes))
      ? []
      : tracking.filter((ref) => !doubtful.some((other) => meet(ref, other)));
  // `--glob` would take a whole name for a folder, so its last letter is made a pattern.
  const globs = believed.map((ref) => (ref.includes("*") ? ref : ref.replace(/.$/, "[$&]")));
  const commits = [
    ...(clone && from.has(plain(clone.url)) ? await cloned(gitDir, clone) : []),
    ...(await lastFetched(gitDir, from)),
  ];
  return { globs, commits: [...new Set(commits)] };
}
