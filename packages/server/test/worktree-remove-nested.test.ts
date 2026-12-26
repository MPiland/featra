/**
 * BUG-93: removing a story's worktree while a repository or another worktree is inside it. The real removal and real
 * git, in temporary repositories; nothing is faked.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { checkoutAt, removeCheckout } from "../src/temp-checkout.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { FOLDER_NOTES, removeWorktree } from "../src/worktree-remove.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { CLEAN, goneSubmodule, WITH_WORK } from "./nested-places.ts";
import { NOT_RECEIVED, RECEIVED } from "./nested-records.ts";
import { mergePuttingAside, remoteRepo, type Site } from "./nested-site.ts";

let repo: CardRepo;
let site: Site;
const remove = (run = runGit) =>
  removeWorktree((root, args, options) => run("git", root, args, options), repo.main, site.folder);
const kept = (named: string) =>
  `The story's folder ${site.folder} is still there. It has work that may not be saved anywhere else: ${named}.`;
const isRegistered = () => repo.git(repo.main, "worktree", "list").includes("[story]");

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

describe("work inside the folder that exists nowhere else (AC1)", () => {
  it.each([...WITH_WORK, ...NOT_RECEIVED])(
    "keeps the whole folder for %s, and names it (AC2)",
    async (_, make, named) => {
      await make(site);
      await expect(remove()).resolves.toEqual({ dropped: false, note: kept(named) });
      expect(isRegistered()).toBe(true);
      expect(existsSync(join(site.folder, ".gitignore"))).toBe(true);
      expect(existsSync(join(site.folder, named.replace(/ \(.*/, "")))).toBe(true);
    },
  );

  it("keeps the folder for a commit in a submodule whose own folder is gone", async () => {
    await goneSubmodule(site);
    const { dropped, note } = await remove();
    expect(dropped).toBe(false);
    expect(note).toMatch(/modules[\\/]sub \(1 commit\)\.$/);
    expect(isRegistered()).toBe(true);
  });

  it("keeps the folder for changes the story's own merge put aside, where git shows none (BUG-98)", async () => {
    await writeFile(join(site.folder, ".gitignore"), ".claude/\nmine/\n");
    mergePuttingAside(repo, site.folder);
    await expect(remove()).resolves.toEqual({
      dropped: false,
      note: kept("the story itself (unfinished merge or update)"),
    });
    expect(repo.git(site.folder, "show", "MERGE_AUTOSTASH:.gitignore")).toContain("mine/");
  });

  it("names every place, first by path", async () => {
    for (const name of ["b", "a"]) {
      await mkdir(join(site.dir, name), { recursive: true });
      repo.git(join(site.dir, name), "init", "-q");
      await writeFile(join(site.dir, name, "one.txt"), "");
      await writeFile(join(site.dir, name, "two.txt"), "");
    }
    await expect(remove()).resolves.toEqual({
      dropped: false,
      note: kept(".claude/nested/a (2 files), .claude/nested/b (2 files)"),
    });
  });
});

describe("a place whose work is all somewhere else", () => {
  it.each([...CLEAN, ...RECEIVED])("goes with the folder: %s", async (_, make) => {
    await make(site);
    await expect(remove()).resolves.toEqual({ dropped: true, note: null });
    expect(existsSync(site.folder)).toBe(false);
  });

  it("isn't looked for through a link out of the folder, which only itself goes", async () => {
    const outside = join(repo.root, "outside");
    await mkdir(outside);
    repo.git(outside, "init", "-q");
    await writeFile(join(outside, "wip.txt"), "mine\n");
    await mkdir(site.dir, { recursive: true });
    await symlink(outside, join(site.dir, "link"), "junction");
    const { dropped, note } = await remove();
    expect(dropped).toBe(true);
    // Git leaves a junction with something in it on Windows, and says that all went well.
    expect(note).toBe(existsSync(site.folder) ? FOLDER_NOTES.folder(site.folder) : null);
    expect(await readFile(join(outside, "wip.txt"), "utf8")).toBe("mine\n");
  });
});

describe("a nested repository's own settings", () => {
  it("run no program, and nothing in it is written", async () => {
    repo.git(site.folder, "clone", "-q", site.url, site.dir);
    const ran = (name: string) => join(repo.root, `ran-${name}`);
    const program = (name: string) =>
      `sh -c 'touch "${ran(name).replaceAll("\\", "/")}"${name === "clean" ? "; cat" : ""}'`;
    repo.git(site.dir, "config", "core.fsmonitor", program("fsmonitor"));
    repo.git(site.dir, "config", "filter.a=b.c.clean", program("clean"));
    repo.git(site.dir, "config", "filter.p.process", program("process"));
    repo.git(site.dir, "config", "filter.p.required", "true");
    await writeFile(join(site.dir, ".git", "info", "attributes"), ".gitignore filter=a=b.c\na.txt filter=p\n");
    // As old as can be, so git has to read them, through their filters, to tell that they are the same.
    for (const file of ["a.txt", ".gitignore"]) await utimes(join(site.dir, file), 1, 1);
    await writeFile(join(site.dir, "wip.txt"), "mine\n");
    const index = join(site.dir, ".git", "index");
    const before = [await readFile(index, "hex"), (await stat(index)).mtimeMs];

    await expect(remove()).resolves.toEqual({ dropped: false, note: kept(".claude/nested (1 file)") });
    expect(["fsmonitor", "clean", "process"].filter((name) => existsSync(ran(name)))).toEqual([]);
    expect([await readFile(index, "hex"), (await stat(index)).mtimeMs]).toEqual(before);

    // The same question asked without the guard does run them, so the settings above are live.
    await runGit("git", site.dir, ["status", "--porcelain"]);
    expect(["fsmonitor", "clean", "process"].filter((name) => existsSync(ran(name)))).toEqual([
      "fsmonitor",
      "clean",
      "process",
    ]);
  });
});

describe("a checkout Featra made for itself", () => {
  it("goes whole, with what the project's commands left in it", async () => {
    const git = createMergeGit();
    const made = await checkoutAt(git, repo.main, "main", "featra-nested-");
    if (!made.ok) throw new Error(made.error);
    const { checkout } = made;
    await mkdir(join(checkout.folder, "fixture"));
    repo.git(join(checkout.folder, "fixture"), "init", "-q");
    await writeFile(join(checkout.folder, "fixture", "made.txt"), "");
    await removeCheckout(git, checkout);
    expect(existsSync(checkout.folder)).toBe(false);
    // Git let it go too, which it doesn't while the look inside keeps a folder.
    expect(repo.git(repo.main, "worktree", "list")).not.toContain("featra-nested-");
  });
});
