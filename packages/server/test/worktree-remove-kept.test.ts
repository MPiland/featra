/**
 * BUG-90: what someone puts in a held worktree's folder after git gave up removing it. Featra still tries the folder
 * for a while then, and must delete only what git left, never what is new or changed. The real removal, real git and
 * real holds (held-folder.ts); each hold ends as the new content arrives, so only Featra's own care keeps it.
 */
import { existsSync } from "node:fs";
import { link, mkdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { FOLDER_NOTES, removeWorktree } from "../src/worktree-remove.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { CAN_HOLD, holdFile, holdFolder, isRemoval, releaseAll, WINDOWS } from "./held-folder.ts";

let repo: CardRepo;
let folder: string;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args);
const remove = (run: typeof runGit) =>
  removeWorktree((root, args, options) => run("git", root, args, options), repo.main, folder);

/** The platform's git, which runs `act` once: at the `nth` look at its worktrees after git's refusal, or right after it (0). */
function then(nth: number, act: () => Promise<unknown>): typeof runGit {
  let looks: number | null = null;
  return async (command, root, args, options) => {
    const r = await runGit(command, root, args, options);
    const refused = looks === null && isRemoval(args) && r.code !== 0;
    if (refused) looks = 0;
    else if (looks !== null && args[1] === "list") looks++;
    else return r;
    if (looks === nth) await act();
    return r;
  };
}

/** Three links in the worktree to `store`, after a folder that is held. */
async function linked(store: string) {
  await mkdir(join(folder, "a-held", "inner"), { recursive: true });
  await writeFile(store, "MIT\n");
  for (const name of ["one", "three", "two"]) await link(store, join(folder, "a-held", name));
  return holdFolder(join(folder, "a-held", "inner"));
}

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "start");
  folder = repo.worktree("story", "story");
});
afterEach(async () => {
  await releaseAll();
  await repo.dispose();
});

describe("what someone puts in the folder after git gave up", { skip: !CAN_HOLD }, () => {
  it.each([
    ["right after git's refusal", 0],
    ["between the tries", 1],
  ])("keeps a new worktree made there %s, uncommitted work included", async (_, nth) => {
    const release = await holdFolder(folder);
    const run = then(nth, async () => {
      git(repo.main, "worktree", "add", "-q", "-b", "next", folder, "main");
      await writeFile(join(folder, "wip.txt"), "not committed\n");
      await release();
    });
    // Git has a worktree there, so no branch may go.
    await expect(remove(run)).resolves.toEqual({ dropped: false, note: FOLDER_NOTES.folder(folder) });
    expect(await readFile(join(folder, "wip.txt"), "utf8")).toBe("not committed\n");
    expect(git(folder, "rev-parse", "--abbrev-ref", "HEAD")).toBe("next");
  });

  it.each([
    [
      "a new repository",
      ".git",
      async () => {
        git(folder, "init", "-q");
      },
    ],
    [
      "another repository's worktree",
      ".git",
      async () => {
        // Not beside the folder: off Windows, the hold makes that read-only.
        const other = join(repo.main, "other");
        git(repo.main, "clone", "-q", repo.main, other);
        git(other, "worktree", "add", "-q", "-b", "theirs", folder);
      },
    ],
    ["a saved file", "saved.txt", () => writeFile(join(folder, "saved.txt"), "keep\n")],
  ])("keeps %s added between the tries", async (_, name, add) => {
    const release = await holdFolder(folder);
    const run = then(1, async () => {
      await add();
      await release();
    });
    await expect(remove(run)).resolves.toEqual({ dropped: true, note: FOLDER_NOTES.folder(folder) });
    expect(existsSync(join(folder, name))).toBe(true);
  });

  it.each([
    ["", false],
    [" with its size and date put back", true],
  ])("keeps a file written again in place%s, and what is beside it", async (_, putBack) => {
    // Git stops at the held folder, so the file after it is left too.
    const log = join(folder, "a-held", "log.txt");
    const date = new Date("2026-01-02T03:04:05Z");
    await mkdir(join(folder, "a-held", "inner"), { recursive: true });
    await writeFile(log, "old\n");
    await utimes(log, date, date);
    const release = await holdFolder(join(folder, "a-held", "inner"));
    const run = then(1, async () => {
      expect(await readFile(log, "utf8")).toBe("old\n");
      await writeFile(log, "new\n");
      if (putBack) await utimes(log, date, date);
      await release();
    });
    await expect(remove(run)).resolves.toEqual({ dropped: true, note: FOLDER_NOTES.folder(folder) });
    expect(await readFile(log, "utf8")).toBe("new\n");
  });

  it("doesn't say the folder is in use once only something new keeps it there", async () => {
    const release = await holdFolder(folder);
    // The first try finds it in use; before the second, the hold is over and a file is there.
    const run = then(2, async () => {
      await writeFile(join(folder, "saved.txt"), "keep\n");
      await release();
    });
    await expect(remove(run)).resolves.toEqual({ dropped: true, note: FOLDER_NOTES.folder(folder) });
  });
});

describe("files that are hard links to one file, as pnpm makes them", { skip: !CAN_HOLD }, () => {
  it("all go, though deleting one changes the others", async () => {
    const store = join(repo.main, "LICENSE");
    const release = await linked(store);
    await expect(remove(then(1, release))).resolves.toEqual({ dropped: true, note: null });
    expect(existsSync(folder)).toBe(false);
    expect(await readFile(store, "utf8")).toBe("MIT\n");
  });

  it("all go when a link outside the folder is deleted between the tries", async () => {
    const store = join(repo.main, "LICENSE");
    const release = await linked(store);
    const run = then(1, async () => {
      expect(existsSync(join(folder, "a-held", "two"))).toBe(true);
      await rm(store);
      await release();
    });
    await expect(remove(run)).resolves.toEqual({ dropped: true, note: null });
    expect(existsSync(folder)).toBe(false);
  });
});

describe("a file another program has open", () => {
  it("goes once it is closed, being still the file git left", { skip: !WINDOWS }, async () => {
    await writeFile(join(folder, "a-log.txt"), "output\n");
    const release = await holdFile(join(folder, "a-log.txt"));
    await expect(remove(then(3, release))).resolves.toEqual({ dropped: true, note: null });
    expect(existsSync(folder)).toBe(false);
  });
});

describe("a folder someone else took away meanwhile", () => {
  it("isn't said to be there after a refusal", async () => {
    git(repo.main, "worktree", "lock", folder);
    const run = then(0, () => rename(folder, `${folder}-moved`));
    await expect(remove(run)).resolves.toEqual({ dropped: false, note: null });
  });

  it("isn't said to be there when git can't answer", { skip: !CAN_HOLD }, async () => {
    const release = await holdFolder(folder);
    let gone = false;
    const taken = then(0, async () => {
      await release();
      await rename(folder, `${folder}-moved`);
      gone = true;
    });
    const run: typeof runGit = async (command, root, args, options) =>
      gone ? { code: 128, stdout: "", stderr: "fatal: unable to read\n" } : taken(command, root, args, options);
    await expect(remove(run)).resolves.toEqual({ dropped: false, note: null });
  });
});
