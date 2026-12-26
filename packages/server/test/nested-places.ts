/**
 * What tools, agents and people put inside a story's folder, for the BUG-93 tests: places with work that exists nowhere
 * else, and places without.
 */
import { existsSync } from "node:fs";
import { mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  bareWithWorktree,
  clone,
  cloneWithTag,
  cloneWithTopic,
  init,
  submodule,
  text,
  worktree,
  worktreeInRebase,
  type Make,
  type Site,
} from "./nested-site.ts";

/** Places with work that exists nowhere else: what each is, how it is made, and how Featra names what is there. */
export const WITH_WORK: [name: string, make: Make, named: string][] = [
  ["a repository of its own with a file", async (s) => (await init(s), text(s.dir)), ".claude/nested (1 file)"],
  [
    "a repository with commits and no remote",
    async (s) => (await init(s), await text(s.dir), s.repo.commit(s.dir, "mine")),
    ".claude/nested (1 commit)",
  ],
  [
    "a worktree with an uncommitted file",
    async (s) => (await worktree(s, "-b", "wip"), text(s.dir)),
    ".claude/nested (1 file)",
  ],
  [
    "a worktree with a commit on a detached HEAD",
    async (s) => (await worktree(s, "--detach"), s.repo.commit(s.dir, "mine")),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone with a stash",
    async (s) => (await clone(s), await text(s.dir), s.repo.git(s.dir, "stash", "-q", "-u")),
    ".claude/nested (1 stash)",
  ],
  [
    "a clone with a commit not pushed",
    async (s) => (await clone(s), s.repo.commit(s.dir, "mine")),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone with a commit only a tag made there has",
    async (s) => {
      await clone(s);
      s.repo.commit(s.dir, "mine");
      s.repo.git(s.dir, "tag", "mine");
      s.repo.git(s.dir, "reset", "-q", "--hard", "HEAD~1");
    },
    ".claude/nested (1 commit)",
  ],
  [
    "a bare repository with a commit pushed only to it",
    async (s) => {
      s.repo.git(s.folder, "init", "-q", "--bare", s.dir);
      s.repo.git(s.folder, "push", "-q", s.dir, "HEAD~1:refs/heads/main");
    },
    ".claude/nested (1 commit)",
  ],
  [
    "a .git file that points nowhere",
    async (s) => {
      await mkdir(s.dir, { recursive: true });
      await writeFile(join(s.dir, ".git"), "gitdir: /not/there\n");
    },
    ".claude/nested (couldn't be checked)",
  ],
  [
    "a .git folder that isn't a repository",
    async (s) => (await mkdir(join(s.dir, ".git"), { recursive: true }), text(s.dir)),
    ".claude/nested (couldn't be checked)",
  ],
  [
    "a repository inside node_modules",
    async (s) =>
      init({ ...s, dir: join(s.dir, "node_modules", "dep") }).then(() => text(join(s.dir, "node_modules", "dep"))),
    ".claude/nested/node_modules/dep (1 file)",
  ],
  [
    "a repository in a clean clone",
    async (s) => (await clone(s), await init({ ...s, dir: join(s.dir, "build") }), text(join(s.dir, "build"))),
    ".claude/nested/build (1 file)",
  ],
  ["a submodule with an uncommitted file", async (s) => text(await submodule(s)), "sub (1 file)"],
  ["a submodule with a commit not pushed", async (s) => s.repo.commit(await submodule(s), "mine"), "sub (1 commit)"],
  // Worktrees kept in a repository's own folder.
  [
    "a worktree inside a bare clone, with a file",
    async (s) => text(await bareWithWorktree(s, "--no-tags")),
    ".claude/nested/main (1 file)",
  ],
  [
    "a bare clone with a tag on no branch: it keeps no log, so nothing says that the tag came from the remote",
    (s) => bareWithWorktree(s),
    ".claude/nested (1 commit)",
  ],
  [
    "a worktree inside a clone's .git, with a file",
    async (s) => {
      await clone(s);
      s.repo.git(s.dir, "worktree", "add", "-q", "-b", "mine", ".git/mine/x");
      await text(join(s.dir, ".git", "mine", "x"));
    },
    ".claude/nested/.git/mine/x (1 file)",
  ],
  // A fetch that brought nothing from a remote.
  [
    "a clone that fetched its own branch",
    async (s) => (await cloneWithTopic(s), s.repo.git(s.dir, "fetch", "-q", ".", "topic")),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone that pulled its own branch",
    async (s) => (await cloneWithTopic(s), s.repo.git(s.dir, "pull", "-q", ".", "topic")),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone that pulled from another clone, since deleted",
    async (s) => {
      await clone(s);
      const other = join(s.repo.root, "other");
      await clone({ ...s, dir: other });
      s.repo.commit(other, "mine");
      s.repo.git(s.dir, "pull", "-q", other, "main");
      await rm(other, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    },
    ".claude/nested (1 commit)",
  ],
  // Refs that a fetch writes, and the user too.
  [
    "a clone that fetches all tags, with a commit and a tag on it",
    async (s) => {
      await clone(s);
      s.repo.git(s.dir, "config", "--add", "remote.origin.fetch", "+refs/tags/*:refs/tags/*");
      s.repo.commit(s.dir, "mine");
      s.repo.git(s.dir, "tag", "mine");
    },
    ".claude/nested (1 commit)",
  ],
  [
    "a clone that fetches onto its own branches, with a commit",
    async (s) => {
      await clone(s);
      s.repo.git(s.dir, "config", "remote.origin.fetch", "+refs/heads/*:refs/heads/*");
      s.repo.commit(s.dir, "mine");
    },
    // Nothing tells its commits from those it got, but the one it was cloned at.
    ".claude/nested (1 commit)",
  ],
  [
    "a mirror with a commit pushed only to it",
    async (s) => {
      await clone(s, "--mirror");
      const from = join(s.repo.root, "from");
      s.repo.git(s.repo.root, "clone", "-q", s.dir, from);
      s.repo.commit(from, "mine");
      s.repo.git(from, "push", "-q", "origin", "main");
    },
    ".claude/nested (4 commits)",
  ],
  [
    "a mirror and a clone of it, as SwiftPM keeps them: the mirror doesn't say what it got",
    async (s) => {
      await clone(s, "--mirror");
      await clone({ ...s, url: pathToFileURL(s.dir).href, dir: `${s.dir}-checkout` });
    },
    ".claude/nested (3 commits), .claude/nested-checkout (3 commits)",
  ],
  [
    "a clone that pushes to a bare repository in the folder",
    async (s) => {
      await clone(s);
      const beside = `${s.dir}-beside`;
      s.repo.git(s.folder, "init", "-q", "--bare", beside);
      s.repo.git(s.dir, "config", "remote.origin.pushurl", beside);
      s.repo.commit(s.dir, "mine");
      s.repo.git(s.dir, "push", "-q", "origin", "main");
    },
    ".claude/nested (4 commits), .claude/nested-beside (3 commits)",
  ],
  // A tag that says nothing of where its commit was made.
  [
    "a clone with a commit only a tag has, made in a worktree since removed",
    (s) => cloneWithTag(s, true),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone that keeps no logs, with a commit only a tag has",
    (s) => cloneWithTag(s, false),
    ".claude/nested (1 commit)",
  ],
  [
    "a clone with such a tag that git has packed since",
    async (s) => {
      await cloneWithTag(s, true);
      s.repo.git(s.dir, "pack-refs", "--all");
      const later = new Date("2100-01-01");
      await utimes(join(s.dir, ".git", "packed-refs"), later, later);
    },
    // The remote's own tag that is on no branch can't be told from it any more.
    ".claude/nested (2 commits)",
  ],
  [
    "a clone with a stash whose log is gone",
    async (s) => {
      await clone(s);
      await writeFile(join(s.dir, "a.txt"), "changed\n");
      s.repo.git(s.dir, "stash", "-q");
      await rm(join(s.dir, ".git", "logs", "refs", "stash"));
    },
    ".claude/nested (2 commits)",
  ],
  // Submodules of a worktree whose repository stays: git keeps them with the worktree's registration.
  [
    "a worktree with a submodule that has a commit not pushed",
    async (s) => {
      await worktree(s, "-b", "wip");
      const sub = await submodule({ ...s, folder: s.dir });
      s.repo.commit(sub, "mine");
      s.repo.commit(s.dir, "newer sub");
    },
    ".claude/nested/sub (1 commit)",
  ],
  [
    "a worktree with a submodule that has a stash",
    async (s) => {
      await worktree(s, "-b", "wip");
      const sub = await submodule({ ...s, folder: s.dir });
      await text(sub);
      s.repo.git(sub, "stash", "-q", "-u");
    },
    ".claude/nested/sub (1 stash)",
  ],
  [
    "a worktree in a rebase that put its changes aside, where git shows none",
    worktreeInRebase,
    ".claude/nested (unfinished rebase or merge)",
  ],
  [
    "a worktree somebody locked",
    async (s) => (await worktree(s, "-b", "done"), s.repo.git(s.repo.main, "worktree", "lock", s.dir)),
    ".claude/nested (locked)",
  ],
  ...["--assume-unchanged", "--skip-worktree"].map((flag): [string, Make, string] => [
    `a clone with a changed file marked ${flag}`,
    async (s) => {
      await clone(s);
      s.repo.git(s.dir, "update-index", flag, "a.txt");
      await writeFile(join(s.dir, "a.txt"), "changed\n");
    },
    ".claude/nested (couldn't be checked)",
  ]),
  [
    "a clone with a damaged branch",
    async (s) => (await clone(s), writeFile(join(s.dir, ".git", "refs", "heads", "mine"), "not a commit\n")),
    ".claude/nested (couldn't be checked)",
  ],
  [
    "a clone with a branch whose commit is missing",
    async (s) => (await clone(s), writeFile(join(s.dir, ".git", "refs", "heads", "mine"), `${"1".repeat(40)}\n`)),
    ".claude/nested (couldn't be checked)",
  ],
];

/** Places whose work is all somewhere else, which go with the folder. */
export const CLEAN: [name: string, make: Make][] = [
  ["a clone", clone],
  [
    "a clone with only files it ignores",
    async (s) => (await clone(s), await mkdir(join(s.dir, "build")), text(join(s.dir, "build"))),
  ],
  ["a shallow clone of a tag that no branch has", (s) => clone(s, "--depth", "1", "--branch", "off")],
  ["a checkout of a tag that no branch has", async (s) => (await clone(s), s.repo.git(s.dir, "checkout", "-q", "off"))],
  ["a bare clone with a worktree inside it", (s) => bareWithWorktree(s, "--no-tags")],
  [
    "a sparse checkout, whose left-out files git marks",
    async (s) => (await clone(s), s.repo.git(s.dir, "sparse-checkout", "set", "--no-cone", "/.gitignore")),
  ],
  ["a worktree on a branch of its own", (s) => worktree(s, "-b", "done")],
  ["a worktree on a detached HEAD that a branch has", (s) => worktree(s, "--detach")],
  ["a new, empty repository", init],
  ["a submodule", submodule],
  [
    "a shallow submodule at an older commit",
    async (s) => {
      const sub = await submodule(s, "--depth", "1");
      const older = s.repo.git(s.up, "rev-parse", "main~1");
      s.repo.git(sub, "fetch", "-q", "--depth", "1", "origin", older);
      s.repo.git(sub, "checkout", "-q", older);
      s.repo.commit(s.folder, "older sub");
    },
  ],
];

/** A commit in the repository of a submodule whose folder is gone: git keeps that with the story's registration. */
export async function goneSubmodule(site: Site) {
  const sub = await submodule(site);
  site.repo.commit(sub, "mine");
  await rm(sub, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  await mkdir(sub);
  site.repo.git(site.folder, "add", "-A");
  if (existsSync(join(sub, ".git"))) throw new Error("The submodule's folder is still there.");
}
