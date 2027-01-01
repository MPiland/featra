/** STORY-26: what a folder changed, read by the real reader from real repositories and files. */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOLDER_CHANGES_LIMITS, FOLDER_CHANGES_MESSAGES } from "@featra/work-format";
import { createChangesReader } from "../src/changes-read.ts";
import type { ChangesTarget } from "../src/changes-target.ts";
import type { CardRepo } from "./card-repo.ts";
import { changesRepo, FEATURE, lines, rows } from "./changes-repo.ts";
import { tempFolder } from "./temp-folder.ts";

const reader = createChangesReader();

let repo: CardRepo;
/** The story's folder, made from the feature's branch. */
let tree: string;
let target: ChangesTarget;

const put = (path: string, text: string | Uint8Array, dir = tree) => writeFile(join(dir, path), text);
const list = async (t = target) => rows(await reader.list(t));
const file = async (path: string, t = target) => lines(await reader.file(t, path));

/** What says a file changed, of the first in the list. */
const mark = async () => {
  const c = await reader.list(target);
  return c.state === "files" ? c.files[0]?.mark : "";
};
const project = (dir = repo.main): ChangesTarget => ({ kind: "folder", dir, from: null });

/** Every file of the repository's own folder, with its time and content. */
async function snapshot() {
  const dir = join(repo.main, ".git");
  const out: string[] = [];
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const path = join(e.parentPath, e.name);
    const at = await stat(path);
    const hash = e.isFile()
      ? createHash("sha1")
          .update(await readFile(path))
          .digest("hex")
      : "";
    out.push(`${path} ${at.mtimeMs} ${hash}`);
  }
  return out.toSorted();
}

beforeEach(async () => {
  ({ repo, tree } = await changesRepo());
  target = { kind: "folder", dir: tree, from: FEATURE };
});
afterEach(() => repo.dispose());

describe("a story's folder", () => {
  it("lists committed, staged, unsaved and new files, with lines per file and in total", async () => {
    await put("a.txt", "one\n2\nthree\nfour\n");
    repo.commit(tree, "committed");
    await put("staged.txt", "s\n");
    repo.git(tree, "add", "staged.txt");
    await unlink(join(tree, "gone.txt"));
    await mkdir(join(tree, "src", "deep"), { recursive: true });
    await put("src/deep/new file.ts", "1\n2\n3");
    await mkdir(join(tree, "out"));
    await put("out/built.js", "ignored");
    const changes = await reader.list(target);
    expect(rows(changes)).toEqual([
      "modified a.txt +2 -1",
      "deleted gone.txt +0 -2",
      "added src/deep/new file.ts +3 -0",
      "added staged.txt +1 -0",
    ]);
    expect(changes).toMatchObject({
      scope: { kind: "story", branch: FEATURE },
      total: { files: 4, added: 6, removed: 3 },
    });
  });

  it("leaves out what others changed on the feature since, also once the story takes it in", async () => {
    await put("a.txt", "one\ntwo\nmine\n");
    repo.commit(tree, "mine");
    await repo.commitOn(FEATURE, (t) => put("theirs.txt", "theirs\n", t), "theirs");
    expect(await list()).toEqual(["modified a.txt +1 -1"]);
    repo.git(tree, "merge", "-q", "--no-edit", FEATURE);
    expect(await list()).toEqual(["modified a.txt +1 -1"]);
  });

  it("leaves it out while that merge waits on a conflict, and lists the file in conflict once", async () => {
    await put("a.txt", "one\nmine\nthree\n");
    repo.commit(tree, "mine");
    const change = async (t: string) => {
      await put("a.txt", "one\ntheirs\nthree\n", t);
      await put("theirs.txt", "theirs\n", t);
    };
    await repo.commitOn(FEATURE, change, "theirs");
    expect(() => repo.git(tree, "merge", "-q", "--no-edit", FEATURE)).toThrow(/merge/);
    expect(await list()).toEqual(["modified a.txt +4 -0"]);
    expect(await file("a.txt")).toEqual([
      [" 1 one", "+2 <<<<<<< HEAD", "+3 mine", "+4 =======", " 5 theirs", `+6 >>>>>>> ${FEATURE}`, " 7 three"],
    ]);
  });

  it("shows a file's changes line by line, whether git tracks it or not", async () => {
    await put("a.txt", "one\n2\nthree\n");
    await put("new.txt", "first\nsecond");
    expect(await file("a.txt")).toEqual([[" 1 one", "-2 two", "+2 2", " 3 three"]]);
    expect(await file("new.txt")).toEqual([["+1 first", "+2 second"]]);
    await unlink(join(tree, "gone.txt"));
    expect(await file("gone.txt")).toEqual([["-1 x", "-2 y"]]);
    expect(await file("same.txt")).toBe("none");
  });

  it("says a binary or very large file instead of lines", async () => {
    await put("logo.png", new Uint8Array([137, 80, 0, 1]));
    await put("huge.txt", "x".repeat(FOLDER_CHANGES_LIMITS.file + 1));
    await put("long.txt", "line\n".repeat(FOLDER_CHANGES_LIMITS.patchLines + 1));
    await put("a.txt", new Uint8Array([0, 1, 2]));
    await put("gone.txt", "line\n".repeat(FOLDER_CHANGES_LIMITS.patchLines + 1));
    expect(await list()).toEqual([
      "modified a.txt binary",
      `modified gone.txt +${FOLDER_CHANGES_LIMITS.patchLines + 1} -2`,
      "added huge.txt large",
      `added logo.png binary`,
      `added long.txt +${FOLDER_CHANGES_LIMITS.patchLines + 1} -0`,
    ]);
    expect(await file("logo.png")).toBe("binary");
    expect(await file("a.txt")).toBe("binary");
    expect(await file("huge.txt")).toBe("large");
    expect(await file("long.txt")).toBe("large");
    expect(await file("gone.txt")).toBe("large");
  });

  it("shows a file git was told to forget, but is still there, as changed", async () => {
    repo.git(tree, "rm", "-q", "--cached", "a.txt");
    await put("a.txt", "now\n");
    expect(await list()).toEqual(["modified a.txt +1 -3"]);
    expect(await file("a.txt")).toEqual([["-1 one", "-2 two", "-3 three", "+1 now"]]);
  });

  it("marks a file anew when an edit keeps its counts", async () => {
    await put("a.txt", "one\n2\nthree\n");
    const before = await mark();
    expect(await mark()).toBe(before);
    await put("a.txt", "one\ntwo!\nthree\n");
    expect(await mark()).not.toBe(before);
  });

  it("lists at most its limit, and counts the rest", async () => {
    await mkdir(join(tree, "many"));
    const n = FOLDER_CHANGES_LIMITS.files + 3;
    for (let i = 0; i < n; i++) await put(`many/${i}.txt`, "x\n");
    const c = await reader.list(target);
    expect(c.state === "files" && [c.files.length, c.total.files]).toEqual([FOLDER_CHANGES_LIMITS.files, n]);
  });

  it("says when the story and its feature share no commit", async () => {
    repo.git(tree, "checkout", "-q", "--orphan", "other");
    repo.git(tree, "commit", "-q", "-m", "apart");
    expect(await list()).toEqual([FOLDER_CHANGES_MESSAGES.apart(FEATURE)]);
  });
});

describe("the project folder", () => {
  it("lists what isn't committed, and nothing once it is", async () => {
    await put("a.txt", "one\n", repo.main);
    await put("new.txt", "n\n", repo.main);
    expect(await list(project())).toEqual(["modified a.txt +0 -2", "added new.txt +1 -0"]);
    repo.commit(repo.main, "done");
    expect(await reader.list(project())).toMatchObject({ state: "files", scope: { kind: "project" }, files: [] });
  });

  it("works before the first commit, and says when there is no repository", async () => {
    const fresh = await tempFolder({ git: true });
    const plain = await tempFolder();
    try {
      await put("a.txt", "a\n", fresh.dir);
      expect(await list(project(fresh.dir))).toEqual(["added a.txt +1 -0"]);
      expect(await file("a.txt", project(fresh.dir))).toEqual([["+1 a"]]);
      expect(await list(project(plain.dir))).toEqual([FOLDER_CHANGES_MESSAGES.noRepo]);
    } finally {
      await fresh.dispose();
      await plain.dispose();
    }
  });

  it("stays in the project when it is a folder of a bigger repository, and out of repositories inside it", async () => {
    const sub = join(repo.main, "app");
    await mkdir(sub);
    await put("in.txt", "a\n", sub);
    repo.commit(repo.main, "app");
    await put("in.txt", "b\n", sub);
    await put("a.txt", "outside\n", repo.main);
    repo.git(repo.main, "worktree", "add", "-q", "--detach", join(sub, "inner"));
    expect(await list(project(sub))).toEqual(["modified in.txt +1 -1"]);
    expect(await file("in.txt", project(sub))).toEqual([["-1 a", "+1 b"]]);
  });
});

describe("a path that isn't a changed file", () => {
  it("is never opened", async () => {
    await writeFile(join(repo.root, "secret.txt"), "secret\n");
    await mkdir(join(tree, "src"));
    await put("src/a.ts", "a\n");
    await expect(reader.file(target, "../secret.txt")).rejects.toThrow(/outside repository/);
    await expect(reader.file(target, join(repo.root, "secret.txt"))).rejects.toThrow(/outside repository/);
    expect(await file(".git")).toBe("none");
    // A folder, and a pattern that would match the file.
    expect(await file("src")).toBe("none");
    expect(await file("src/*")).toBe("none");
  });

  it("is never reached through a link out of the folder", async () => {
    const outside = join(repo.root, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "secret.txt"), "secret\n");
    // A junction needs no permission on Windows; elsewhere it is a link like any other.
    await symlink(outside, join(tree, "linked"), "junction");
    // Git for Windows walks into it; elsewhere git lists the link, which shows where it points.
    const c = await reader.list(target);
    expect(c.state === "files" && c.files.filter((f) => f.path !== "linked")).toEqual([]);
    const inside = await reader.file(target, "linked/secret.txt").catch(() => ({ state: "none" }));
    expect(inside).toEqual({ state: "none" });
  });

  it("isn't shown where a folder of tracked files became a link out", async () => {
    await mkdir(join(tree, "src"));
    await put("src/a.ts", "mine\n");
    repo.commit(tree, "src");
    const outside = join(repo.root, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "a.ts"), "secret\n");
    await rm(join(tree, "src"), { recursive: true });
    await symlink(outside, join(tree, "src"), "junction");
    expect(JSON.stringify(await reader.file(target, "src/a.ts"))).not.toContain("secret");
  });
});

describe("reading", () => {
  it("writes nothing to the repository, though the index is out of date, and asks for no lock", async () => {
    await put("a.txt", "one\n2\nthree\n");
    await put("new.txt", "n\n");
    // Touched and not changed: a git that may write would refresh the index for it.
    await utimes(join(tree, "same.txt"), new Date(0), new Date(0));
    const before = await snapshot();
    expect(await list()).toEqual(["modified a.txt +1 -1", "added new.txt +1 -0"]);
    await file("a.txt");
    await file("new.txt");
    expect(await snapshot()).toEqual(before);
  });

  it("goes on while an agent's git holds the index", async () => {
    await put("a.txt", "one\n2\nthree\n");
    const lock = join(repo.main, ".git", "worktrees", "story", "index.lock");
    await writeFile(lock, "");
    expect(await list()).toEqual(["modified a.txt +1 -1"]);
    expect(await file("a.txt")).toHaveLength(1);
    expect((await stat(lock)).size).toBe(0);
  });
});
