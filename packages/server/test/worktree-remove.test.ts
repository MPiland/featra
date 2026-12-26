/**
 * BUG-90: a worktree whose folder something holds as Featra removes it. The real removal and real git in a temporary
 * repository, with real holds (held-folder.ts); git's answers are faked only where a test says git was refused before it
 * deleted anything, or can't answer.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runGit } from "../src/git-run.ts";
import { createMergeGit, REMOVE_NOTES } from "../src/merge-git.ts";
import { checkoutAt, removeCheckout } from "../src/temp-checkout.ts";
import { FOLDER_NOTES, removeWorktree, worktreeFolders } from "../src/worktree-remove.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import {
  CAN_HOLD,
  heldNote,
  holdFile,
  holdFolder,
  isRemoval,
  releaseAll,
  releasedOnceRefused,
  WINDOWS,
} from "./held-folder.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args);
const listed = () => worktreeFolders(git(repo.main, "worktree", "list", "--porcelain"));
const hasBranch = (name: string) => git(repo.main, "branch", "--list", name) !== "";
const removeStory = (folder: string, run = runGit) =>
  createMergeGit("git", run).removeStory(repo.main, folder, "none.md", "story", "main");
const remove = (folder: string, run = runGit) =>
  removeWorktree((root, args, options) => run("git", root, args, options), repo.main, folder);

/** Where Featra makes story worktrees, and one beside the repository. */
const PLACES = [
  ["inside the repository", "main/.claude/worktrees/story"],
  ["outside the repository", "story"],
] as const;

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, ".gitignore"), ".claude/\na-held/\nz-held/\nnode_modules\n");
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "start");
});
afterEach(async () => {
  await releaseAll();
  await repo.dispose();
});

describe("a folder held for a moment (AC1)", () => {
  it.each(PLACES)("goes with its branch, %s", { skip: !CAN_HOLD }, async (_, name) => {
    const folder = repo.worktree("story", name);
    const { run, refusals } = releasedOnceRefused(await holdFolder(folder));
    await expect(removeStory(folder, run)).resolves.toEqual({ remains: [], removed: true });
    expect(refusals[0]).toMatch(/^error: failed to delete /);
    expect(existsSync(folder)).toBe(false);
    expect(hasBranch("story")).toBe(false);
  });

  it("is tried again while the hold lasts", { skip: !CAN_HOLD }, async () => {
    const folder = repo.worktree("story", "story");
    const release = await holdFolder(folder);
    let asked = 0;
    // Featra asks git for its worktrees before each try: the hold ends at the third after git's refusal.
    const run: typeof runGit = async (command, root, args, options) => {
      const r = await runGit(command, root, args, options);
      if (args[1] === "list" && !worktreeFolders(r.stdout).some((f) => f.endsWith("/story")) && ++asked === 3) {
        await release();
      }
      return r;
    };
    await expect(remove(folder, run)).resolves.toEqual({ dropped: true, note: null });
    expect(asked).toBeGreaterThanOrEqual(3);
    expect(existsSync(folder)).toBe(false);
  });

  it("goes when its registration was held too", { skip: !WINDOWS }, async () => {
    const folder = repo.worktree("story", "story");
    // A file git reads for nothing, and deletes before the registration's own: git then still lists the worktree.
    const held = join(repo.main, ".git", "worktrees", "story", "a-held");
    await writeFile(held, "");
    const releases = [await holdFolder(folder), await holdFile(held)];
    const { run } = releasedOnceRefused(async () => {
      for (const release of releases) await release();
    });
    await expect(removeStory(folder, run)).resolves.toEqual({ remains: [], removed: true });
    expect(existsSync(folder)).toBe(false);
    expect(listed()).toHaveLength(1);
    expect(hasBranch("story")).toBe(false);
  });

  // Regression (BUG-101): what Featra's own look wrote in the registration was taken for new work when the clock was
  // behind the files'. Here it stands still from before the look until git's removal has run.
  it("goes by a clock that is behind too", { skip: !WINDOWS }, async () => {
    const folder = repo.worktree("story", "story");
    const date = new Date("2026-01-02T03:04:05Z");
    await utimes(join(folder, "notes.txt"), date, date);
    const held = join(repo.main, ".git", "worktrees", "story", "a-held");
    await writeFile(held, "");
    const releases = [await holdFolder(folder), await holdFile(held)];
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const { run, refusals } = releasedOnceRefused(async () => {
      clock.mockRestore();
      for (const release of releases) await release();
    });
    try {
      await expect(removeStory(folder, run)).resolves.toEqual({ remains: [], removed: true });
    } finally {
      clock.mockRestore();
    }
    expect(refusals).toHaveLength(1);
    expect(existsSync(folder)).toBe(false);
  });
});

describe("a hold that lasts (AC2)", () => {
  it.each(PLACES)("leaves only the folder, and says so, %s", { skip: !CAN_HOLD }, async (_, name) => {
    const folder = repo.worktree("story", name);
    await holdFolder(folder);
    await expect(removeStory(folder)).resolves.toEqual({ remains: [heldNote(folder)], removed: true });
    expect(await readdir(folder)).toEqual([]);
    expect(listed()).toHaveLength(1);
    expect(hasBranch("story")).toBe(false);
  });

  it("leaves only the open file of a folder with one, and says the folder is in use", { skip: !WINDOWS }, async () => {
    const folder = repo.worktree("story", "story");
    for (const sub of ["a-held", "z-held"]) {
      await mkdir(join(folder, sub));
      await writeFile(join(folder, sub, "log.txt"), "output\n");
    }
    await holdFile(join(folder, "a-held", "log.txt"));
    await expect(removeStory(folder)).resolves.toEqual({ remains: [REMOVE_NOTES.inUse(folder)], removed: true });
    expect(await readdir(folder, { recursive: true })).toEqual(["a-held", join("a-held", "log.txt")]);
    expect(hasBranch("story")).toBe(false);
  });

  it("keeps the registration of a worktree whose folder is only away", { skip: !CAN_HOLD }, async () => {
    const away = repo.worktree("away", "away");
    const folder = repo.worktree("story", "story");
    await rename(away, `${away}-unplugged`);
    await holdFolder(folder);
    await removeStory(folder);
    await releaseAll();
    await rename(`${away}-unplugged`, away);
    expect(git(away, "rev-parse", "--abbrev-ref", "HEAD")).toBe("away");
  });
});

/** A worktree with an edit nobody committed, and a check that it is all still there. */
async function withEdit() {
  const folder = repo.worktree("story", "story");
  await writeFile(join(folder, "notes.txt"), "not committed\n");
  const whole = async () => {
    expect(await readFile(join(folder, "notes.txt"), "utf8")).toBe("not committed\n");
    expect(git(folder, "rev-parse", "--abbrev-ref", "HEAD")).toBe("story");
    expect(git(folder, "status", "--porcelain")).toContain("notes.txt");
  };
  return { folder, whole };
}

/** The platform's git, whose removal is refused in `said`'s words with nothing deleted, and `list` as a test sets it. */
const refusing =
  (said: string, list: typeof runGit = runGit): typeof runGit =>
  async (command, root, args, options) => {
    if (isRemoval(args)) return { code: 255, stdout: "", stderr: said };
    return args[1] === "list" ? list(command, root, args, options) : runGit(command, root, args, options);
  };
const DENIED = "error: failed to delete 'story': Invalid argument\n";
const noAnswer = async () => ({ code: 128, stdout: "", stderr: "fatal: unable to read the repository\n" });

const stays = (folder: string) => ({ dropped: false, note: FOLDER_NOTES.folder(folder) });

describe("a removal git refused before it deleted anything (AC4)", () => {
  it("leaves a locked worktree as it is, uncommitted work included", async () => {
    const { folder, whole } = await withEdit();
    git(repo.main, "worktree", "lock", folder);
    await expect(remove(folder)).resolves.toEqual(stays(folder));
    await whole();
  });

  it("leaves a worktree git still has as it is, even when git says it failed to delete it", async () => {
    const { folder, whole } = await withEdit();
    await expect(remove(folder, refusing(DENIED))).resolves.toEqual(stays(folder));
    await whole();
  });

  it("deletes nothing when git can't say whether it still has the worktree", async () => {
    const { folder, whole } = await withEdit();
    let asked = 0;
    const onceOnly: typeof runGit = (...args) => (++asked === 1 ? runGit(...args) : noAnswer());
    await expect(remove(folder, refusing(DENIED, onceOnly))).resolves.toEqual(stays(folder));
    await expect(remove(folder, refusing(DENIED, noAnswer))).resolves.toEqual(stays(folder));
    expect(asked).toBe(2);
    await whole();
  });

  it("deletes nothing on any other error, even when git no longer lists the worktree", async () => {
    const { folder, whole } = await withEdit();
    let asked = 0;
    const thenGone: typeof runGit = async (...args) =>
      ++asked === 1 ? runGit(...args) : { code: 0, stdout: "", stderr: "" };
    await expect(remove(folder, refusing("fatal: not now\n", thenGone))).resolves.toEqual(stays(folder));
    await whole();
  });
});

describe("a temporary checkout's folder, held for a moment", () => {
  it("goes, with its registration", { skip: !WINDOWS }, async () => {
    const made = await checkoutAt(createMergeGit(), repo.main, "main", "featra-held-test-");
    if (!made.ok) throw new Error(made.error);
    const { folder } = made.checkout;
    const { run, refusals } = releasedOnceRefused(await holdFolder(folder));
    await removeCheckout(createMergeGit("git", run), made.checkout);
    expect(refusals).not.toEqual([]);
    expect(existsSync(folder)).toBe(false);
    expect(listed()).toHaveLength(1);
  });
});

describe("a link out of the folder", () => {
  it("goes, and what it leads to stays", { skip: !CAN_HOLD }, async () => {
    const shared = join(repo.main, "node_modules");
    await mkdir(shared);
    await writeFile(join(shared, "package.txt"), "the user's\n");
    const folder = repo.worktree("story", "story");
    // A junction on Windows, a symbolic link elsewhere; the held folder comes first, so git stops before the link.
    await mkdir(join(folder, "a-held", "inner"), { recursive: true });
    await symlink(shared, join(folder, "node_modules"), "junction");
    const release = await holdFolder(join(folder, "a-held", "inner"));
    let linkLeft = false;
    const { run } = releasedOnceRefused(async () => {
      linkLeft ||= existsSync(join(folder, "node_modules"));
      await release();
    });
    await expect(remove(folder, run)).resolves.toEqual({ dropped: true, note: null });
    // Only Windows lists a folder's files in order, so only there is the link sure to be left to Featra.
    expect(linkLeft || !WINDOWS).toBe(true);
    expect(existsSync(folder)).toBe(false);
    expect(await readFile(join(shared, "package.txt"), "utf8")).toBe("the user's\n");
  });
});
