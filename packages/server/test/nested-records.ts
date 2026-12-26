/**
 * Repositories inside a story's folder that turn on what they have recorded of their remotes (BUG-93, BUG-98): those
 * with commits that no remote that stays is known to have, and those whose commits all are.
 */
import { rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { clone, cloneWithTag, cloneWithTopic, gone, init, type Make, type Site } from "./nested-site.ts";

/** A URL that git never asks here: only what it recorded counts. */
const ELSEWHERE = "https://example.invalid/app.git";

/** A clone of another clone, which has the commit `mine` and is deleted once `then` is done. */
const cloneOfGone = async (s: Site, then: () => void = () => {}) => {
  const other = join(s.repo.root, "other");
  await clone({ ...s, dir: other }, "--no-tags");
  s.repo.commit(other, "mine");
  await clone({ ...s, url: other });
  then();
  await gone(other);
};

/** The remote `two` in a clone, with a commit of its own, fetched and then deleted. */
const fetchedFromGone = async (s: Site) => {
  const two = join(s.repo.root, "two");
  await clone({ ...s, dir: two });
  s.repo.commit(two, "mine");
  s.repo.git(s.dir, "remote", "add", "two", two);
  s.repo.git(s.dir, "fetch", "-q", "two");
  await gone(two);
};

/** Commits that exist nowhere else as far as anyone can tell: what each is, how it is made, and how Featra names it. */
export const NOT_RECEIVED: [name: string, make: Make, named: string][] = [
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
  // A remote that is gone, whatever the settings say now (BUG-98).
  ["a clone of a folder that is gone", (s) => cloneOfGone(s), ".claude/nested (3 commits)"],
  [
    "a clone of a folder that is gone, whose URL was changed",
    (s) => cloneOfGone(s, () => s.repo.git(s.dir, "remote", "set-url", "origin", ELSEWHERE)),
    ".claude/nested (3 commits)",
  ],
  [
    "a clone of a folder that is gone, with another remote in its place",
    (s) =>
      cloneOfGone(s, () => {
        s.repo.git(s.dir, "remote", "remove", "origin");
        s.repo.git(s.dir, "remote", "add", "origin", ELSEWHERE);
      }),
    ".claude/nested (3 commits)",
  ],
  [
    "a clone with refs of a remote that is gone, under those another remote writes",
    async (s) => {
      await clone(s);
      s.repo.git(s.dir, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/*");
      await fetchedFromGone(s);
    },
    ".claude/nested (1 commit)",
  ],
  [
    "a clone with refs of a remote that is gone, beside those of one that stays, which still count",
    async (s) => {
      await clone(s);
      s.repo.commit(s.up, "three");
      s.repo.git(s.dir, "fetch", "-q");
      await fetchedFromGone(s);
    },
    ".claude/nested (1 commit)",
  ],
  [
    "a clone whose settings send its remote's URL to a bare repository in the folder",
    async (s) => {
      await clone(s);
      const beside = `${s.dir}-beside`;
      s.repo.git(s.folder, "init", "-q", "--bare", beside);
      s.repo.git(s.dir, "remote", "set-url", "origin", ELSEWHERE);
      s.repo.git(s.dir, "config", `url.${beside.replaceAll("\\", "/")}.insteadOf`, ELSEWHERE);
      s.repo.commit(s.dir, "mine");
      s.repo.git(s.dir, "push", "-q", "origin", "main");
    },
    ".claude/nested (4 commits), .claude/nested-beside (3 commits)",
  ],
];

/** Repositories whose commits a remote that stays is known to have, which go with the folder. */
export const RECEIVED: [name: string, make: Make][] = [
  [
    "a clone of a folder that stays, whose URL was changed",
    async (s) => (await clone(s, "--no-tags"), s.repo.git(s.dir, "remote", "set-url", "origin", ELSEWHERE)),
  ],
  [
    "a clone of a folder that is gone, which fetched from its new URL since",
    async (s) => {
      const other = join(s.repo.root, "other");
      await clone({ ...s, dir: other }, "--no-tags");
      await clone({ ...s, url: other });
      s.repo.git(s.dir, "remote", "set-url", "origin", s.url);
      s.repo.git(s.dir, "fetch", "-q", "--no-tags");
      await gone(other);
    },
  ],
  [
    "a clone of one branch, whose fetches name no pattern",
    async (s) => {
      await clone(s, "--single-branch", "--branch", "main");
      s.repo.commit(s.up, "three");
      s.repo.git(s.dir, "fetch", "-q");
      // The last fetch is of something else, so only the branch's own ref tells.
      s.repo.git(s.dir, "fetch", "-q", "origin", "off");
    },
  ],
  [
    "a repository set up by hand, which fetched from its remote",
    async (s) => {
      await init(s);
      s.repo.git(s.dir, "remote", "add", "origin", s.url);
      s.repo.git(s.dir, "fetch", "-q");
      s.repo.git(s.dir, "checkout", "-q", "main");
    },
  ],
];
