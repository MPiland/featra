/**
 * What tools, agents and people put inside a story's folder, for the BUG-93 tests: places with work that exists nowhere
 * else, and places without. Those that turn on what a repository has recorded of its remotes are in `nested-records.ts`.
 */
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  bareWithWorktree,
  clone,
  gone,
  init,
  submodule,
  text,
  worktree,
  worktreeInMerge,
  worktreeInPatch,
  worktreeInRebase,
  worktreeOutside,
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
    ".claude/nested (unfinished merge or update)",
  ],
  [
    "a worktree in a merge that put its changes aside, where git shows none",
    worktreeInMerge,
    ".claude/nested (unfinished merge or update)",
  ],
  ["a worktree with a patch that didn't apply", worktreeInPatch, ".claude/nested (unfinished merge or update)"],
  [
    "a worktree with a commit that only a ref of its own has, which goes with it",
    async (s) => {
      await worktree(s, "--detach");
      s.repo.commit(s.dir, "mine");
      s.repo.git(s.dir, "update-ref", "refs/worktree/mine", "HEAD");
    },
    ".claude/nested (1 commit)",
  ],
  // A repository that a worktree somewhere else can't do without (BUG-98).
  [
    "a clone with a worktree outside the folder",
    async (s) => {
      await clone(s);
      const outside = await worktreeOutside(s);
      await text(outside);
      s.repo.git(outside, "add", "wip.txt");
    },
    ".claude/nested (needed by 1 folder elsewhere)",
  ],
  [
    "a bare clone with a worktree outside the folder",
    async (s) => (await bareWithWorktree(s, "--no-tags"), worktreeOutside(s)),
    ".claude/nested (needed by 1 folder elsewhere)",
  ],
  [
    "a clone with a locked worktree that is away, as on a drive that isn't plugged in",
    async (s) => {
      await clone(s);
      const outside = await worktreeOutside(s);
      s.repo.git(s.dir, "worktree", "lock", outside);
      await gone(outside);
    },
    ".claude/nested (needed by 1 folder elsewhere)",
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
  [
    "a clone with a worktree outside the folder that is gone",
    async (s) => (await clone(s), gone(await worktreeOutside(s))),
  ],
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
  await gone(sub);
  await mkdir(sub);
  site.repo.git(site.folder, "add", "-A");
  if (existsSync(join(sub, ".git"))) throw new Error("The submodule's folder is still there.");
}
