/**
 * What tools, agents and people put inside a story's folder, for the BUG-93 tests: real repositories, worktrees and
 * submodules, each made in `dir` by the git a user would run. `up` is the remote they are cloned from.
 */
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { CardRepo } from "./card-repo.ts";

export interface Site {
  repo: CardRepo;
  /** The story's worktree. */
  folder: string;
  /** Where the place goes: an ignored folder in it, not there yet. */
  dir: string;
  /** The remote's folder, and its URL. */
  up: string;
  url: string;
}

const text = (dir: string, name = "wip.txt") => writeFile(join(dir, name), "not saved anywhere else\n");

/** The remote: `main` with two commits, and a tag `off` on a commit that no branch has. */
export async function remoteRepo(repo: CardRepo) {
  const up = join(repo.root, "up");
  await mkdir(up);
  repo.git(up, "init", "-q", "-b", "main");
  await writeFile(join(up, ".gitignore"), "build/\n");
  repo.commit(up, "one");
  await text(up, "a.txt");
  repo.commit(up, "two");
  repo.git(up, "checkout", "-q", "--detach");
  repo.commit(up, "off");
  repo.git(up, "tag", "off");
  repo.git(up, "checkout", "-q", "main");
  return { up, url: pathToFileURL(up).href };
}

const init = async ({ repo, dir }: Site) => {
  await mkdir(dir, { recursive: true });
  repo.git(dir, "init", "-q", "-b", "main");
};
const clone = async ({ repo, folder, dir, url }: Site, ...options: string[]) => {
  repo.git(folder, "clone", "-q", ...options, url, dir);
};
const worktree = async ({ repo, dir }: Site, ...options: string[]) => {
  repo.git(repo.main, "worktree", "add", "-q", ...options, dir);
};
/** The submodule at `sub`, committed on the story's branch; the folder it is in. */
const submodule = async ({ repo, folder, url }: Site, ...options: string[]) => {
  repo.git(folder, "-c", "protocol.file.allow=always", "submodule", "add", "-q", ...options, url, "sub");
  repo.commit(folder, "add sub");
  return join(folder, "sub");
};

type Make = (site: Site) => Promise<unknown>;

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
  [
    "a mirror and a clone of it, as SwiftPM keeps them",
    async (s) => {
      await clone(s, "--mirror");
      await clone({ ...s, url: pathToFileURL(s.dir).href, dir: `${s.dir}-checkout` });
    },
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
