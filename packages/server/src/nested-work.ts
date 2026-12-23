/**
 * Work that would go with a story's folder though it is nobody's to delete (BUG-93): what a repository or worktree
 * inside the folder has that exists nowhere else.
 *
 * - Files changed or untracked there. Those it ignores don't count, as the story's own don't.
 * - In a repository that goes with the folder: its stashes, and the commits that no remote has as last fetched. A
 *   submodule's repository goes too: git keeps it in the story's registration.
 * - In a worktree of a repository that stays: the commits on its detached HEAD that no branch or tag there has.
 *
 * One that git can't answer for counts as having work. Everything is read, never the network, so what a remote lost
 * since the last fetch isn't known.
 */
import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { openForeign, type Ask, type Git } from "./foreign-git.ts";
import { findRepos } from "./nested-repos.ts";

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
}

/** How many repositories are asked at once: few, since each starts several gits, and starting one holds the server up. */
const AT_ONCE = 2;

const lines = (out: string) => out.split(/\r?\n/).filter(Boolean);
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
async function gitDirOf(checkout: string): Promise<string | null> {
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
  const linked = await stat(file).then(
    () => true,
    () => false,
  );
  return linked ? pointed(file, "", gitDir) : gitDir;
};

/**
 * The commits a fetch wrote down by themselves, as `rev-list` leaves them out: the last one's, and where a shallow
 * history ends. A submodule's commit is often fetched that way, with no branch that has it.
 */
async function fetchedCommits(gitDir: string): Promise<string> {
  const files = ["FETCH_HEAD", "shallow"].map((name) => readFile(join(gitDir, name), "utf8").catch(() => ""));
  const shas = (await Promise.all(files)).join("\n").match(/^[0-9a-f]{40,64}/gm) ?? [];
  return shas.map((sha) => `^${sha}\n`).join("");
}

/** Reflog entries that only move to a commit that was there already: any other made it, or may have. */
const MOVES = /^(?:clone|checkout|reset|fetch|branch): /;

/**
 * The commits that go with a repository that no remote has. A clone's tags can hold commits that are on no branch of
 * its remote, and a tag doesn't say where it came from: those count only when the reflog, which has to begin with the
 * clone, says they were made here.
 */
async function ownCommits(ask: Ask, gitDir: string, fetched: readonly string[]): Promise<string[] | null> {
  const got = await fetchedCommits(gitDir);
  const known = [
    "--remotes",
    ...fetched.flatMap((ref) => ["--exclude=refs/stash", ref.includes("*") ? `--glob=${ref}` : ref]),
  ];
  const beyond = async (...not: string[]) => {
    const refs = ["--exclude=refs/stash", ...(not.length > 0 ? ["--exclude=refs/tags/*"] : []), "--all"];
    const out = await ask(["rev-list", "--ignore-missing", "--stdin", ...refs, "--not", ...known, ...not], got);
    return out === null ? null : lines(out);
  };
  const all = await beyond();
  if (all === null || all.length === 0) return all;
  const untagged = await beyond("--tags");
  const log = await ask(["log", "--walk-reflogs", "--all", "--format=%H%x09%gs"]);
  if (untagged === null || log === null) return null;
  const entries = lines(log).map((line) => line.split("\t"));
  if (!entries.some(([, subject]) => subject?.startsWith("clone: "))) return all;
  const made = new Set(entries.filter(([, subject]) => !MOVES.test(subject ?? "")).map(([sha]) => sha));
  const beyondTags = new Set(untagged);
  return all.filter((sha) => made.has(sha) || beyondTags.has(sha));
}

/** Refs that belong to one worktree and go with it. */
const OWN_REFS = ["refs/bisect/*", "refs/worktree/*", "refs/rewritten/*"];

async function headCommits(ask: Ask): Promise<string[] | null> {
  const not = [...OWN_REFS.map((ref) => `--exclude=${ref}`), "--glob=refs/*"];
  const out = await ask(["rev-list", "--ignore-missing", "HEAD", "--not", ...not]);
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

const count = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

/** The work in `place` that would be lost; null when there is none. */
async function workIn(git: Git, place: Place): Promise<NestedWork | null> {
  const unknown = { path: place.path, what: null, key: "unknown" };
  const { gitDir, workTree, commits } = place;
  if (gitDir === null) return unknown;
  const repo = await openForeign(git, { gitDir, workTree });
  if (!repo) return unknown;
  const { ask, fetched } = repo;
  const [status, own, stash] = await Promise.all([
    workTree === null ? "" : ask(STATUS),
    commits === "all" ? ownCommits(ask, gitDir, fetched) : commits === "head" ? headCommits(ask) : [],
    commits === "all" ? ask(["rev-list", "--ignore-missing", "--walk-reflogs", "refs/stash", "--"]) : "",
  ]);
  if (status === null || own === null || stash === null) return unknown;
  const files = status.split("\0").filter(Boolean);
  const stashes = lines(stash);
  const what = [
    ...count(files.length, "file", "files"),
    ...count(stashes.length, "stash", "stashes"),
    ...count(own.length, "commit", "commits"),
  ].join(", ");
  if (what === "") return null;
  return {
    path: place.path,
    what,
    key: createHash("sha256")
      .update(JSON.stringify([files, stashes, own]))
      .digest("hex"),
  };
}

/** The unsaved work in repositories and worktrees inside the worktree at `folder`, in the order of their paths. */
export async function nestedWork(git: Git, folder: string): Promise<NestedWork[]> {
  const at = await realpath(folder).catch(() => folder);
  const registration = await registrationOf(at);
  const found = await findRepos(at, registration ? [join(registration, "modules")] : []);
  const goes = (path: string) => isIn(path, at) || (registration !== null && isIn(path, registration));
  const named = (path: string) => (isIn(path, at) ? relative(at, path).replaceAll("\\", "/") || "." : path);

  const places = await Promise.all(
    found.checkouts.map(async (path): Promise<Place> => {
      const gitDir = await gitDirOf(path);
      const common = gitDir && (await commonOf(gitDir));
      const linked = common !== gitDir;
      const commits = !common ? "none" : goes(common) ? (linked ? "none" : "all") : linked ? "head" : "none";
      return { path: named(path), gitDir: common && gitDir, workTree: path, commits };
    }),
  );
  // Those with no folder of their own here: bare ones, and those whose worktree is elsewhere or gone.
  const seen = new Set(places.filter((p) => p.commits === "all").map((p) => p.gitDir));
  for (const gitDir of found.gitDirs) {
    if (!seen.has(gitDir)) places.push({ path: named(gitDir), gitDir, workTree: null, commits: "all" });
  }

  const work: NestedWork[] = found.unread.map((path) => ({ path: named(path), what: null, key: "unread" }));
  for (let i = 0; i < places.length; i += AT_ONCE) {
    const some = await Promise.all(places.slice(i, i + AT_ONCE).map((place) => workIn(git, place)));
    work.push(...some.filter((w) => w !== null));
  }
  return work.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** A place with work, as the user is told it: its path, and what is there. */
export const nestedLabel = ({ path, what }: NestedWork): string => `${path} (${what ?? "couldn't be checked"})`;
