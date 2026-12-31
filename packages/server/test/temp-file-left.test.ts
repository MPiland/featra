/**
 * BUG-134: the temporary file Featra writes a card or its config through is nobody's work, though git lists it while a
 * save runs, and after a crash. It never stops Merge, Abandon or removing a folder; a file of the user's with a name
 * like it still does. Real merge, abandon, scanner and git; the chat manager and the clock are faked.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MERGE_MESSAGES } from "@featra/work-format";
import { isTempFile, tempFor } from "../src/atomic-write.ts";
import { runGit } from "../src/git-run.ts";
import { createMergeGit, REMOVE_NOTES } from "../src/merge-git.ts";
import { nestedWork } from "../src/nested-work.ts";
import { stillSo } from "../src/outside-item.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { abandonWorld } from "./story-abandon-world.ts";

/** Names like Featra's that it never gives. */
const LIKE_IT = [
  ".notes.featra-tmp",
  ".0123456789a.featra-tmp",
  ".0123456789abc.featra-tmp",
  ".0123456789AB.featra-tmp",
  "0123456789ab.featra-tmp",
  ".0123456789ab.featra-tmp.txt",
  "x.0123456789ab.featra-tmp",
];

/** Leaves the file that a crash in the middle of a save in `folder` leaves. */
async function leave(folder: string): Promise<string> {
  const file = tempFor(join(folder, "card.md"));
  await writeFile(file, "half\n");
  return file;
}

describe("the name of a temporary file", () => {
  it.each(LIKE_IT)("isn't %s, for a file or a folder", (name) => {
    expect([name, `cards/${name}`, `${name}/card.md`].map(isTempFile)).toEqual([false, false, false]);
  });

  it("is known in any folder, and as the folder a file is in", () => {
    const name = basename(tempFor("card.md"));
    expect([name, `.featra/cards/${name}`, `${name}/.featra/cards/a.md`].map(isTempFile)).toEqual([true, true, true]);
  });
});

describe("a story with a temporary file left in its folder", () => {
  const a = abandonWorld();
  const { m } = a;
  const { w } = m;
  const cards = () => join(w.tree, ".featra", "cards");
  const merge = () => m.merges.merge(w.repo.main, "STORY-1");
  const start = async () => {
    await a.start({ remote: false });
    await m.verified();
  };

  it("merges, and its folder goes", async () => {
    await start();
    await leave(cards());
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.treeExists()).toBe(false);
  });

  it("has its folder removed when the file came while it merged", async () => {
    await start();
    m.onRetire = async () => void (await leave(cards()));
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.treeExists()).toBe(false);
  });

  it("merges when an agent committed one that is gone since", async () => {
    await start();
    const file = await leave(cards());
    w.repo.commit(w.tree, "everything");
    await rm(file);
    m.checked = w.repo.git(w.tree, "rev-parse", "HEAD");
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.treeExists()).toBe(false);
  });

  it("isn't merged over a file of the user's with a name like it", async () => {
    await start();
    await writeFile(join(w.tree, ".notes.featra-tmp"), "mine\n");
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.dirty("STORY-1", [".notes.featra-tmp"]));
  });

  it("isn't said to have unsaved work before Abandon, which removes the folder", async () => {
    await start();
    w.repo.commit(w.tree, "its card");
    await leave(cards());
    const warning = await a.check();
    expect(warning.files).toEqual([]);
    await expect(a.abandon(false, warning.token)).resolves.toMatchObject({ remains: [] });
    expect(a.treeExists()).toBe(false);
  });
});

describe("git's list of what isn't committed", () => {
  let repo: CardRepo;
  let folder: string;
  const git = createMergeGit();
  beforeEach(async () => {
    repo = await cardRepo();
    withIdentity(repo);
    await writeFile(join(repo.main, "mine.txt"), "a file of the user's, long enough to be known again\n");
    repo.commit(repo.main, "start");
    folder = repo.worktree("story", "story");
  });
  afterEach(() => repo.dispose());

  it("leaves out a temporary file added to the index, also one gone since", async () => {
    const file = await leave(folder);
    repo.git(folder, "add", "-A");
    expect(await git.uncommitted(folder, "")).toEqual([]);
    await rm(file);
    expect(await git.uncommitted(folder, "")).toEqual([]);
  });

  it("still has a file of the user's that git takes for renamed to a temporary one", async () => {
    repo.git(folder, "mv", "mine.txt", basename(tempFor("card.md")));
    expect(repo.git(folder, "status", "--porcelain")).toMatch(/^R /);
    expect(await git.uncommitted(folder, "")).toEqual(["mine.txt"]);
  });

  it("doesn't keep the Inbox saying that a folder still has changes", async () => {
    const notes = [REMOVE_NOTES.kept(folder)];
    const item = { story: "STORY-1", title: "One", since: "2026-12-29T00:00:00Z", folder, branch: "story", notes };
    const seen = { common: repo.main, top: repo.main, trees: [], branches: ["story"], stories: {} };
    const now = () => stillSo(item, seen, git);
    await leave(folder);
    expect((await now())?.notes).toEqual([REMOVE_NOTES.folder(folder)]);
    await writeFile(join(folder, ".notes.featra-tmp"), "mine\n");
    expect((await now())?.notes).toEqual([REMOVE_NOTES.kept(folder)]);
  });

  it("doesn't count one in a repository inside the folder as work", async () => {
    const inside = join(folder, "inside");
    await mkdir(inside);
    repo.git(inside, "init", "-q");
    await leave(inside);
    const work = () => nestedWork((root, args, options) => runGit("git", root, args, options), folder);
    expect(await work()).toEqual([]);
    await writeFile(join(inside, ".notes.featra-tmp"), "mine\n");
    expect(await work()).toMatchObject([{ path: "inside", what: "1 file" }]);
  });
});
