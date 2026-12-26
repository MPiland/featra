/**
 * Work that would go with a story's folder though it is nobody's to delete (BUG-93): what a repository or worktree
 * inside the folder has that may exist nowhere else.
 *
 * - Files changed or untracked there. Those it ignores don't count, as the story's own don't.
 * - In a repository that goes with the folder: its stashes, and every commit that git hasn't recorded as received from a
 *   remote that stays (`received.ts`). A submodule's repository goes too: git keeps it in its worktree's registration.
 * - In a worktree of a repository that stays: the commits on its detached HEAD that no branch or tag there has.
 * - A rebase or merge that isn't finished (`unfinished.ts`): git can have put changed files aside in it, and shows
 *   none. The story's own too, though nothing else of the story is looked at here (BUG-98).
 * - A worktree somebody locked, which is git's way to say that it must stay.
 * - In a repository that goes: a worktree of it that is somewhere else, which can't do without it (BUG-98).
 *
 * Any doubt counts as work: what git can't answer for, or not in time. Everything is read, never the network, so what a
 * remote lost since the last fetch isn't known. A commit that only a reflog has isn't counted.
 */
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { openForeign, type Ask, type Git } from "./foreign-git.ts";
import { findRepos, isGone, stopped } from "./nested-repos.ts";
import { received, type Received } from "./received.ts";
import { unfinishedIn } from "./unfinished.ts";

/** Unsaved work in one repository or worktree. */
export interface NestedWork {
  /** Where, from the story's folder. */
  path: string;
  /** What there is, as `2 files, 1 stash`; null when git couldn't say. */
  what: string | null;
  /** Tells this work from the same place's work after a change. */
  key: string;
}

/** Whose commits go with the folder: all of the repository's, only this worktree's HEAD, or none. */
type Commits = "all" | "head" | "none";

interface Place {
  path: string;
  /** Null when it can't be told. */
  gitDir: string | null;
  workTree: string | null;
  commits: Commits;
  /** Whether it is a worktree somebody locked. */
  locked: boolean;
}

/** How long the whole look may take: a tree of 38,000 files with ten clones in it takes 1 to 2 seconds. */
const LOOK_MS = 10_000;

/** How many repositories are asked at once: few, since each starts several gits, and starting one holds the server up. */
const AT_ONCE = 2;

const lines = (out: string) => out.split(/\r?\n/).filter(Boolean);
const isThere = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );
const real = (path: string) => realpath(path).catch(() => null);
const isIn = (path: string, folder: string) => {
  const from = relative(folder, path);
  return !/^\.\.(?:[\\/]|$)/.test(from) && !isAbsolute(from);
};

/** The path that `file` names after `prefix`, from the folder `from`; null when it names none that is there. */
async function pointed(file: string, prefix: string, from: string): Promise<string | null> {
  const text = await readFile(file, "utf8").catch(() => "");
  const to = text.startsWith(prefix) ? text.slice(prefix.length).trim() : "";
  return to === "" ? null : real(resolve(from, to));
}

/** The repository's own folder that the `.git` in `checkout` is or names. */
export async function gitDirOf(checkout: string): Promise<string | null> {
  const dotGit = join(checkout, ".git");
  const isDir = await stat(dotGit).then(
    (s) => s.isDirectory(),
    () => false,
  );
  return isDir ? real(dotGit) : pointed(dotGit, "gitdir:", checkout);
}

/** The folder in the repository's own `worktrees/` that registers the worktree at `at`; null when it can't be told. */
export async function registrationOf(at: string): Promise<string | null> {
  const folder = await gitDirOf(at);
  return folder && basename(dirname(folder)) === "worktrees" ? folder : null;
}

/** The repository that a worktree's `gitDir` belongs to: itself, unless it is a registration. Null when unknown. */
const commonOf = async (gitDir: string): Promise<string | null> => {
  const file = join(gitDir, "commondir");
  return (await isThere(file)) ? pointed(file, "", gitDir) : gitDir;
};

/** The commits of a repository that goes, but those it `got` from a remote. Its stash is among them when `stash`. */
async function ownCommits(ask: Ask, got: Received, stash: boolean): Promise<string[] | null> {
  const refs = [...(stash ? [] : ["--exclude=refs/stash"]), "--all"];
  const known = got.globs.map((glob) => `--glob=${glob}`);
  const commits = got.commits.map((commit) => `^${commit}\n`).join("");
  const out = await ask(["rev-list", "--stdin", ...refs, "--not", ...known], commits);
  return out === null ? null : lines(out);
}

/** Refs that belong to one worktree and go with it. */
const OWN_REFS = ["refs/bisect/*", "refs/worktree/*", "refs/rewritten/*"];

async function headCommits(ask: Ask): Promise<string[] | null> {
  const not = [...OWN_REFS.map((ref) => `--exclude=${ref}`), "--glob=refs/*"];
  const out = await ask(["rev-list", "HEAD", "--not", ...not]);
  return out === null ? null : lines(out);
}

const STATUS = [
  "status",
  "--porcelain=v1",
  "-z",
  "--untracked-files=all",
  "--no-renames",
  // A submodule's files are looked at where it is found; here, only whether it is at another commit.
  "--ignore-submodules=dirty",
];

/**
 * Whether a file is there that git was told not to look at (`assume-unchanged`, `skip-worktree`), so `git status`
 * wouldn't say that it changed. A sparse checkout marks the files it leaves out so, and those aren't there. Null when
 * git can't say.
 */
async function hidesFiles(ask: Ask, workTree: string): Promise<boolean | null> {
  const out = await ask(["ls-files", "-v", "-z"]);
  if (out === null) return null;
  for (const entry of out.split("\0")) {
    if (/^[a-zS] /.test(entry) && (await isThere(join(workTree, entry.slice(2))))) return true;
  }
  return false;
}

const count = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

const unchecked = ({ path }: Place): NestedWork => ({ path, what: null, key: "unknown" });

/** What the user reads for these, in the product's words. */
export const NESTED_COPY = {
  unfinished: "unfinished merge or update",
  elsewhere: (n: number) => `needed by ${n} ${n === 1 ? "folder" : "folders"} elsewhere`,
} as const;

/** Null for what is gone; any other error is thrown on, as it doesn't say that. */
const nullIfGone = (err: unknown): null => {
  if (isGone(err)) return null;
  throw err;
};

/** Where the worktree is that `registration` is for; null when it is gone. Throws when that can't be told. */
async function worktreeOf(registration: string): Promise<string | null> {
  const to = await readFile(join(registration, "gitdir"), "utf8").catch(nullIfGone);
  return to === null ? null : realpath(resolve(registration, to.trim())).catch(nullIfGone);
}

/**
 * The worktrees of the repository at `gitDir` that don't go with it: those that are there, or can't be read, so nobody
 * knows that they are gone, or that somebody locked. Null when it can't be told which it has.
 */
async function worktreesElsewhere(gitDir: string, goes: (path: string) => boolean): Promise<string[] | null> {
  const names = await readdir(join(gitDir, "worktrees")).catch((err: unknown) => (isGone(err) ? [] : null));
  if (names === null) return null;
  const elsewhere: string[] = [];
  for (const name of names) {
    const registration = join(gitDir, "worktrees", name);
    const at = await worktreeOf(registration).catch(() => undefined);
    const stays = at === null ? await isThere(join(registration, "locked")) : at === undefined || !goes(at);
    if (stays) elsewhere.push(name);
  }
  return elsewhere;
}

/** The work in `place` that would be lost; null when there is none. `goes` says whether a folder goes. */
async function workIn(git: Git, place: Place, goes: (path: string) => boolean): Promise<NestedWork | null> {
  const unknown = unchecked(place);
  const { gitDir, workTree, commits, locked } = place;
  const repo = gitDir && (await openForeign(git, { gitDir, workTree }));
  if (!repo) return unknown;
  const { ask, config } = repo;
  const all = commits === "all";
  // Each git takes a while to start, so one with nothing to find isn't.
  const stashed = all && (await isThere(join(gitDir, "logs", "refs", "stash")));
  const stash = stashed ? await ask(["rev-list", "--ignore-missing", "--walk-reflogs", "refs/stash", "--"]) : "";
  if (stash === null) return unknown;
  const stashes = lines(stash);
  const [status, hides, own] = await Promise.all([
    workTree === null ? "" : ask(STATUS),
    workTree === null ? false : hidesFiles(ask, workTree),
    // A stash its reflog doesn't have is told as commits.
    all ? ownCommits(ask, await received(gitDir, config, goes), stashes.length === 0) : [],
  ]);
  const head = commits === "head" ? await headCommits(ask) : [];
  const unfinished = await unfinishedIn(gitDir).catch(() => undefined);
  const elsewhere = all ? await worktreesElsewhere(gitDir, goes) : [];
  if (
    status === null ||
    hides !== false ||
    own === null ||
    head === null ||
    unfinished === undefined ||
    elsewhere === null
  )
    return unknown;
  const files = status.split("\0").filter(Boolean);
  const what = [
    ...count(files.length, "file", "files"),
    ...count(stashes.length, "stash", "stashes"),
    ...count(own.length + head.length, "commit", "commits"),
    ...(unfinished === null ? [] : [NESTED_COPY.unfinished]),
    ...(elsewhere.length === 0 ? [] : [NESTED_COPY.elsewhere(elsewhere.length)]),
    ...(locked ? ["locked"] : []),
  ].join(", ");
  if (what === "") return null;
  return {
    path: place.path,
    what,
    key: createHash("sha256")
      .update(JSON.stringify([files, stashes, own, head, unfinished, elsewhere, locked]))
      .digest("hex"),
  };
}

/** The repository or worktree checked out at `path`, named `name`. */
async function placeAt(path: string, name: string, goes: (path: string) => boolean): Promise<Place> {
  const gitDir = await gitDirOf(path);
  const common = gitDir && (await commonOf(gitDir));
  const linked = common !== gitDir;
  const commits = !common ? "none" : goes(common) ? (linked ? "none" : "all") : linked ? "head" : "none";
  const locked = linked && gitDir !== null && (await isThere(join(gitDir, "locked")));
  return { path: name, gitDir: common && gitDir, workTree: path, commits, locked };
}

/** How the story's own rebase or merge is named, beside the paths of what is inside its folder. */
const OWN = "the story itself";

/**
 * The unsaved work in repositories and worktrees inside the worktree at `folder`, in the order of their paths, and its
 * own rebase or merge that isn't finished. When `signal` stops it, the gits it runs end, and what it didn't get to
 * couldn't be checked.
 */
export async function nestedWork(
  git: Git,
  folder: string,
  signal = AbortSignal.timeout(LOOK_MS),
): Promise<NestedWork[]> {
  const timed: Git = async (root, args, options) => {
    signal.throwIfAborted();
    return git(root, args, { ...options, signal });
  };
  const late = stopped(signal);
  /** What `work` finds, else `otherwise`: a drive that doesn't answer can't be stopped, as git can, so it isn't waited for. */
  const inTime = <T>(work: Promise<T>, otherwise: T): Promise<T> => Promise.race([work, late.then(() => otherwise)]);
  const at = await realpath(folder).catch(() => folder);
  const registration = await registrationOf(at);
  /** What goes: the folder, and the registrations of the worktrees in it, where git keeps their submodules. */
  const going = [at, ...(registration ? [registration] : [])];
  const goes = (path: string) => going.some((root) => isIn(path, root));
  const named = (path: string) => (isIn(path, at) ? relative(at, path).replaceAll("\\", "/") || "." : path);

  const work: NestedWork[] = [];
  const places: Place[] = [];
  const gitDirs: string[] = [];
  let whole = true;
  // More are added while it runs.
  for (const root of going) {
    const found = await findRepos(root, signal);
    gitDirs.push(...found.gitDirs);
    work.push(...found.unread.map((path) => ({ path: named(path), what: null, key: "unread" })));
    whole &&= found.whole;
    for (const path of found.checkouts) {
      const name = named(path);
      const unknown: Place = { path: name, gitDir: null, workTree: path, commits: "none", locked: false };
      const place = await inTime(placeAt(path, name, goes), unknown);
      places.push(place);
      if (place.commits === "head" && place.gitDir && !goes(place.gitDir)) going.push(place.gitDir);
    }
  }
  if (!whole) work.push({ path: "the rest of it", what: null, key: "unread" });
  // Those with no folder of their own here: bare ones, and those whose worktree is elsewhere or gone.
  const seen = new Set(places.filter((p) => p.commits === "all").map((p) => p.gitDir));
  for (const gitDir of gitDirs) {
    if (!seen.has(gitDir)) places.push({ path: named(gitDir), gitDir, workTree: null, commits: "all", locked: false });
  }

  for (let i = 0; i < places.length; i += AT_ONCE) {
    const some = await Promise.all(
      places.slice(i, i + AT_ONCE).map((place) => inTime(workIn(timed, place, goes), unchecked(place))),
    );
    work.push(...some.filter((w) => w !== null));
  }
  // Last, so that one begun meanwhile is seen.
  const own = registration && (await unfinishedIn(registration).catch(() => undefined));
  if (own === undefined) work.push({ path: OWN, what: null, key: "unread" });
  if (own) work.push({ path: OWN, what: NESTED_COPY.unfinished, key: own });
  return work.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** A place with work, as the user is told it: its path, and what is there. */
export const nestedLabel = ({ path, what }: NestedWork): string => `${path} (${what ?? "couldn't be checked"})`;
