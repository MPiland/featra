/**
 * BUG-98: guards of the look inside a story's folder, each on its own: what the user confirmed in Abandon is told from
 * what came in its place, a worktree elsewhere that can't be read isn't taken for gone, and what a remote wrote is
 * believed only where the settings leave no doubt. Real git and the real look; nothing is faked.
 */
import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Git } from "../src/foreign-git.ts";
import { runGit } from "../src/git-run.ts";
import { nestedWork } from "../src/nested-work.ts";
import { received, type Config } from "../src/received.ts";
import { removeWorktree } from "../src/worktree-remove.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { clone, mergePuttingAside, remoteRepo, text, worktree, worktreeInMerge, type Site } from "./nested-site.ts";

const WINDOWS = process.platform === "win32";
const real: Git = (root, args, options) => runGit("git", root, args, options);

let repo: CardRepo;
let site: Site;
const look = () => nestedWork(real, site.folder);

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, ".gitignore"), ".claude/\n");
  repo.commit(repo.main, "start");
  repo.commit(repo.main, "next");
  const folder = repo.worktree("story", "main/.claude/worktrees/story");
  site = { repo, folder, dir: join(folder, ".claude", "nested"), ...(await remoteRepo(repo)) };
});
afterEach(() => repo.dispose());

/** How a removal the user confirmed ends once `change` put other work in the place of what was shown as `before`. */
async function confirmedThen(change: () => unknown) {
  const mayLose = await look();
  const [before] = mayLose.map(({ path, what }) => `${path} (${what})`);
  await change();
  const changed = await removeWorktree(real, repo.main, site.folder, { mayLose });
  const again = await removeWorktree(real, repo.main, site.folder, { mayLose: await look() });
  return { before, changed, again };
}
/** It keeps the folder, and names what reads as `named` did, until that is confirmed too. */
const asksAgain = (named: string) => ({
  before: named,
  changed: {
    dropped: false,
    note: `The story's folder ${site.folder} is still there. It has work that may not be saved anywhere else: ${named}.`,
  },
  again: { dropped: true, note: null },
});
/** The merge in `folder` cancelled, and another begun that puts `file` aside as `content`. */
async function mergeAgain(folder: string, file: string, content: string) {
  repo.git(folder, "merge", "--abort");
  await writeFile(join(folder, file), content);
  mergePuttingAside(repo, folder);
}

describe("work the user let go keeps the folder once other work is in its place, which reads the same", () => {
  it("in a merge of a worktree in it", async () => {
    await worktreeInMerge(site);
    await expect(confirmedThen(() => mergeAgain(site.dir, "a.txt", "changed again\n"))).resolves.toEqual(
      asksAgain(".claude/nested (unfinished merge or update)"),
    );
  });

  it("in the story's own merge", async () => {
    await writeFile(join(site.folder, ".gitignore"), ".claude/\nmine/\n");
    mergePuttingAside(repo, site.folder);
    await expect(confirmedThen(() => mergeAgain(site.folder, ".gitignore", ".claude/\nother/\n"))).resolves.toEqual(
      asksAgain("the story itself (unfinished merge or update)"),
    );
  });

  it("in which folder elsewhere needs a repository in it", async () => {
    await clone(site);
    const [one, two] = [join(repo.root, "one"), join(repo.root, "two")];
    repo.git(site.dir, "worktree", "add", "-q", "--detach", one);
    const other = () => {
      repo.git(site.dir, "worktree", "remove", "--force", one);
      repo.git(site.dir, "worktree", "add", "-q", "--detach", two);
    };
    await expect(confirmedThen(other)).resolves.toEqual(asksAgain(".claude/nested (needed by 1 folder elsewhere)"));
  });
});

/** Runs `work` while nobody can read the folder `shut`. */
async function whileShut(shut: string, work: () => Promise<unknown>) {
  const user = process.env.USERNAME ?? "";
  if (WINDOWS) execFileSync("icacls", [shut, "/deny", `${user}:(OI)(CI)(RX)`]);
  else await chmod(shut, 0o000);
  try {
    await work();
  } finally {
    if (WINDOWS) execFileSync("icacls", [shut, "/remove:d", user]);
    else await chmod(shut, 0o700);
  }
}

describe("a worktree elsewhere", () => {
  it("counts when its folder can't be read, so nobody knows that it is gone", async () => {
    await clone(site);
    const shut = join(repo.root, "shut");
    await mkdir(shut);
    repo.git(site.dir, "worktree", "add", "-q", "--detach", join(shut, "away"));
    await whileShut(shut, () =>
      expect(look()).resolves.toMatchObject([{ path: ".claude/nested", what: "needed by 1 folder elsewhere" }]),
    );
  });

  it("can't be ruled out when the list of them can't be read", async () => {
    await clone(site);
    const list = join(site.dir, ".git", "worktrees");
    await mkdir(list);
    await whileShut(list, () =>
      expect(look()).resolves.toMatchObject([
        { path: ".claude/nested", what: null },
        { path: ".claude/nested/.git/worktrees", what: null },
      ]),
    );
  });

  it("is found when git names it from its own folder (worktree.useRelativePaths)", async () => {
    await clone(site);
    const away = join(repo.root, "away");
    repo.git(site.dir, "worktree", "add", "-q", "--detach", away);
    const registration = join(site.dir, ".git", "worktrees", "away");
    await writeFile(join(registration, "gitdir"), `${relative(registration, join(away, ".git"))}\n`);
    await expect(look()).resolves.toMatchObject([{ what: "needed by 1 folder elsewhere" }]);
  });
});

it("a worktree that names its repository from its own folder is looked in (worktree.useRelativePaths)", async () => {
  await worktree(site, "-b", "wip");
  const file = join(site.dir, ".git");
  const to = (await readFile(file, "utf8")).slice("gitdir: ".length).trim();
  await rm(file);
  await writeFile(file, `gitdir: ${relative(site.dir, to).replaceAll("\\", "/")}\n`);
  await text(site.dir);
  await expect(look()).resolves.toMatchObject([{ path: ".claude/nested", what: "1 file" }]);
});

it("the story's own merge or rebase that can't be read counts as one", async () => {
  await rm(join(repo.main, ".git", "worktrees", "story", "HEAD"));
  await expect(look()).resolves.toMatchObject([{ path: "the story itself", what: null }]);
});

const believed = async (...config: Config) => (await received(join(site.folder, "none"), config, () => false)).globs;

describe("what a remote wrote", () => {
  const STAYS = "https://example.invalid/shared";

  it("isn't believed of a remote that names no place", async () => {
    await clone(site);
    repo.git(site.dir, "config", "remote.old.fetch", "+refs/heads/*:refs/remotes/old/*");
    repo.git(site.dir, "checkout", "-q", "--detach");
    repo.commit(site.dir, "mine");
    repo.git(site.dir, "update-ref", "refs/remotes/old/mine", "HEAD");
    repo.git(site.dir, "checkout", "-q", "main");
    await expect(look()).resolves.toMatchObject([{ path: ".claude/nested", what: "1 commit" }]);
  });

  it("isn't believed where a remote that is gone can write the same file, whatever its case", async () => {
    const globs = believed(
      ["remote.a.url", STAYS],
      ["remote.a.fetch", "+refs/heads/*:refs/remotes/Shared/*"],
      ["remote.b.url", join(repo.root, "gone")],
      ["remote.b.fetch", "+refs/heads/*:refs/remotes/shared/*"],
    );
    await expect(globs).resolves.toEqual([]);
  });

  it("is believed beside a remote that is gone whose refs end in another way", async () => {
    const globs = believed(
      ["remote.a.url", STAYS],
      ["remote.a.fetch", "+refs/heads/*:refs/remotes/all/*/a"],
      ["remote.b.url", join(repo.root, "gone")],
      ["remote.b.fetch", "+refs/heads/*:refs/remotes/all/*/b"],
    );
    await expect(globs).resolves.toEqual(["refs/remotes/all/*/a"]);
  });
});
