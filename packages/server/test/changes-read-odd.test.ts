/** STORY-26: files that can't be read, take a folder's place, hide in others or try to run something, in real repositories. */
import fs from "node:fs";
import { mkdir, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLDER_CHANGES_LIMITS } from "@featra/work-format";
import { createChangesReader } from "../src/changes-read.ts";
import type { ChangesTarget } from "../src/changes-target.ts";
import { runGit } from "../src/git-run.ts";
import type { CardRepo } from "./card-repo.ts";
import { changesRepo, FEATURE, forbidReading, lines, rows, submodule } from "./changes-repo.ts";

const reader = createChangesReader();
let repo: CardRepo;
let tree: string;
let target: ChangesTarget;

const put = (path: string, text: string | Uint8Array) => writeFile(join(tree, path), text);
const list = async (t = target) => rows(await reader.list(t));
const file = async (path: string, t = target) => lines(await reader.file(t, path));
const project = (): ChangesTarget => ({ kind: "folder", dir: tree, from: null });

beforeEach(async () => {
  ({ repo, tree } = await changesRepo());
  target = { kind: "folder", dir: tree, from: FEATURE };
});
afterEach(() => repo.dispose());

describe("a file that can't be read", () => {
  it("is marked in the list, which has the others and their lines", async () => {
    await put("a.txt", "one\n2\nthree\n");
    await put("gone.txt", "locked\n");
    await unlink(join(tree, "same.txt"));
    await put("new.txt", "n\n");
    await forbidReading(join(tree, "gone.txt"));
    const changes = await reader.list(target);
    expect(rows(changes)).toEqual([
      "modified a.txt +1 -1",
      "modified gone.txt unread",
      "added new.txt +1 -0",
      "deleted same.txt +0 -1",
    ]);
    expect(changes).toMatchObject({ total: { files: 4, added: 2, removed: 2 } });
    expect(await file("gone.txt")).toBe("unread");
    expect(await file("a.txt")).toEqual([[" 1 one", "-2 two", "+2 2", " 3 three"]]);
  });

  it("says so when git doesn't track it, instead of no lines", async () => {
    await put("new.txt", "secret\n");
    await forbidReading(join(tree, "new.txt"));
    expect(await list()).toEqual(["added new.txt unread"]);
    expect(await file("new.txt")).toBe("unread");
  });

  // Only Linux lets a file have a name that isn't UTF-8.
  it.runIf(process.platform === "linux")("says so when its name isn't text", async () => {
    const odd = Buffer.concat([Buffer.from(`${tree}/caf`), Buffer.from([0xe9]), Buffer.from(".txt")]);
    await writeFile(odd, "x\n");
    try {
      expect(await list()).toEqual(["added caf\ufffd.txt unread"]);
      expect(await file("caf\ufffd.txt")).toBe("unread");
    } finally {
      // Removing the folder finds its files by name.
      await unlink(odd);
    }
  });

  it("says so for the lines of one git tracks by such a name", async () => {
    const odd = Buffer.concat([Buffer.from("100644 "), Buffer.from(repo.git(tree, "hash-object", "-w", "a.txt"))]);
    const entry = Buffer.concat([odd, Buffer.from("\tcaf"), Buffer.from([0xe9]), Buffer.from(".txt\0")]);
    await runGit("git", tree, ["update-index", "-z", "--index-info"], { input: entry });
    repo.git(tree, "commit", "-q", "-m", "odd name");
    expect(await list(project())).toEqual(["deleted caf\ufffd.txt +0 -3"]);
    expect(await file("caf\ufffd.txt", project())).toBe("unread");
    expect(await file("caf\ufffd.txt")).toBe("unread");
  });
});

describe("what a file's text can do", () => {
  it("never hides a change behind a line end git doesn't know", async () => {
    await put("a.txt", `function x()\r{\n${"same\n".repeat(9)}old\n`);
    repo.commit(tree, "one");
    await put("a.txt", `function x()\r{\n${"same\n".repeat(9)}new\n`);
    expect(await file("a.txt", project())).toEqual([[" 8 same", " 9 same", " 10 same", "-11 old", "+11 new"]]);
  });
});

describe("a file and a folder in each other's place", () => {
  it("shows a file's own lines alone when it took a folder's", async () => {
    await mkdir(join(tree, "src"));
    await put("src/a.ts", "inner\n");
    repo.commit(tree, "folder");
    await rm(join(tree, "src"), { recursive: true });
    await put("src", "outer\n");
    expect(await list(project())).toEqual(["added src +1 -0", "deleted src/a.ts +0 -1"]);
    expect(await file("src", project())).toEqual([["+1 outer"]]);
    repo.git(tree, "add", "-A");
    expect(await file("src", project())).toEqual([["+1 outer"]]);
    expect(await file("src/a.ts", project())).toEqual([["-1 inner"]]);
  });

  it("shows a deleted file's lines alone when a folder took its place", async () => {
    await unlink(join(tree, "a.txt"));
    await mkdir(join(tree, "a.txt"));
    await put("a.txt/in.ts", "inner\n");
    expect(await file("a.txt")).toEqual([["-1 one", "-2 two", "-3 three"]]);
    expect(await file("a.txt/in.ts")).toEqual([["+1 inner"]]);
    repo.commit(tree, "folder");
    expect(await file("a.txt")).toEqual([["-1 one", "-2 two", "-3 three"]]);
  });
});

describe("a submodule", () => {
  it("shows the commit it is at, new and changed", async () => {
    const first = await submodule(repo, tree, "sub");
    expect(await list()).toEqual(["added sub +1 -0"]);
    expect(await file("sub")).toEqual([[`+1 Subproject commit ${first}`]]);
    repo.commit(tree, "sub");
    repo.git(
      join(tree, "sub"),
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "on",
    );
    const then = repo.git(join(tree, "sub"), "rev-parse", "HEAD");
    expect(await file("sub", project())).toEqual([[`-1 Subproject commit ${first}`, `+1 Subproject commit ${then}`]]);
  });

  it("is told from the folder it replaced, and from one that replaced it", async () => {
    // Characters that mean something in a pattern are only a name here.
    const name = "s[u]b";
    await mkdir(join(tree, name));
    await put(`${name}/in.txt`, "inner\n");
    repo.commit(tree, "folder");
    await rm(join(tree, name), { recursive: true });
    repo.git(tree, "add", "-A");
    const at = await submodule(repo, tree, name);
    expect(await list(project())).toEqual([`added ${name} +1 -0`, `deleted ${name}/in.txt +0 -1`]);
    expect(await file(name, project())).toEqual([[`+1 Subproject commit ${at}`]]);
    expect(await file(`${name}/in.txt`, project())).toEqual([["-1 inner"]]);
    repo.commit(tree, "submodule");
    await rm(join(tree, name), { recursive: true, force: true });
    // While its entry is there, git takes a folder in its place for a submodule that wasn't fetched.
    repo.git(tree, "add", "-A");
    await mkdir(join(tree, name));
    await put(`${name}/in.txt`, "back\n");
    repo.git(tree, "add", "-A");
    expect(await file(name, project())).toEqual([[`-1 Subproject commit ${at}`]]);
    expect(await file(`${name}/in.txt`, project())).toEqual([["+1 back"]]);
  });
});

describe("many new files", () => {
  it("are looked for without blocking the server", async () => {
    for (let i = 0; i < 40; i++) {
      await mkdir(join(tree, "many", `${i}`), { recursive: true });
      await put(`many/${i}/x.txt`, "x\n");
    }
    const sync = vi.spyOn(fs.realpathSync, "native");
    try {
      expect(await list()).toHaveLength(40);
      await file("many/3/x.txt");
      expect(sync).not.toHaveBeenCalled();
    } finally {
      sync.mockRestore();
    }
  });

  it("say how many weren't counted past the limit, and never fill it with files outside the folder", async () => {
    const outside = join(repo.root, "outside");
    await mkdir(join(outside, "deep"), { recursive: true });
    for (let i = 0; i < 30; i++) await writeFile(join(outside, "deep", `${i}.txt`), "secret\n");
    await symlink(outside, join(tree, "Linked"), "junction");
    await mkdir(join(tree, "many"));
    const n = FOLDER_CHANGES_LIMITS.files + 3;
    for (let i = 0; i < n; i++) await put(`many/${i}.txt`, "x\n");
    await put("zz.txt", "x\n");
    repo.git(tree, "add", "zz.txt");
    const c = await reader.list(target);
    if (c.state !== "files") throw new Error("no list");
    expect(c.files).toHaveLength(FOLDER_CHANGES_LIMITS.files);
    expect(JSON.stringify(c.files)).not.toContain("deep");
    // Elsewhere than on Windows git lists the link itself, which takes one place.
    const link = process.platform === "win32" ? 0 : 1;
    expect(c.total).toEqual({ files: n + 1 + link, added: n - 3 + 1, removed: 0, uncounted: 3 + link });
  });
});

describe("repositories inside the folder", () => {
  it("are named, as their files aren't listed", async () => {
    for (const name of ["one", "two", "three", "four", "five", "six", "app/seven"]) {
      await mkdir(join(tree, name), { recursive: true });
      repo.git(join(tree, name), "init", "-q");
      await put(`${name}/x.txt`, "x\n");
      repo.commit(join(tree, name), "x");
    }
    const c = await reader.list(target);
    expect(rows(c)).toEqual([]);
    expect(c).toMatchObject({ inner: { count: 7, paths: ["app/seven", "five", "four", "one", "six"] } });
  });
});

/** A program that leaves a mark once it runs, in the words of git's own shell. */
const marks = async (name: string, then: string) => {
  const script = join(repo.root, name).replaceAll("\\", "/");
  await writeFile(script, `#!/bin/sh\necho ran >> "${script}.ran"\n${then}\n`, { mode: 0o755 });
  return { script, ran: () => readFile(`${script}.ran`, "utf8").catch(() => "") };
};

describe("what the project sets for git", () => {
  it("starts no file monitor", async () => {
    const monitor = await marks("monitor.sh", "printf 'token\\0/\\0'");
    repo.git(repo.main, "config", "core.fsmonitor", monitor.script);
    await put("a.txt", "one\n2\nthree\n");
    expect(await list()).toEqual(["modified a.txt +1 -1"]);
    await file("a.txt");
    expect(await monitor.ran()).toBe("");
  });

  it("starts no diff tool or text converter, for a folder or a merge", async () => {
    const tool = await marks("tool.sh", "echo tool");
    const converter = await marks("text.sh", "echo converted");
    repo.git(repo.main, "config", "diff.external", tool.script);
    repo.git(repo.main, "config", "diff.odd.textconv", converter.script);
    repo.git(repo.main, "config", "diff.drawn.command", tool.script);
    await put(".gitattributes", "a.txt diff=odd\ngone.txt diff=drawn\n");
    await put("a.txt", "one\n2\nthree\n");
    await put("gone.txt", "x\nz\n");
    repo.commit(tree, "mine");
    const merged: ChangesTarget = {
      kind: "merged",
      dir: tree,
      into: "main",
      feature: false,
      tip: "",
      story: { id: "STORY-1", pr: "https://github.com/acme/app/pull/7", branch: null },
    };
    repo.git(tree, "checkout", "-q", "-B", "squash", "main");
    repo.git(tree, "merge", "-q", "--squash", "featra/story-1-changes");
    repo.git(tree, "commit", "-q", "-m", "All of it (#7)");
    repo.git(repo.main, "reset", "-q", "--hard", "squash");
    for (const of of [target, merged]) {
      expect(await list(of)).toEqual(["added .gitattributes +2 -0", "modified a.txt +1 -1", "modified gone.txt +1 -1"]);
      expect(await file("a.txt", of)).toEqual([[" 1 one", "-2 two", "+2 2", " 3 three"]]);
      expect(await file("gone.txt", of)).toEqual([[" 1 x", "-2 y", "+2 z"]]);
    }
    expect([await tool.ran(), await converter.ran()]).toEqual(["", ""]);
  });

  it("is told to take no optional lock, by every git it runs", async () => {
    const told: (string | undefined)[] = [];
    const watched = createChangesReader({
      gitRun: (command, dir, args, options) => {
        told.push(options?.env?.GIT_OPTIONAL_LOCKS);
        return runGit(command, dir, args, options);
      },
    });
    await put("a.txt", "one\n2\nthree\n");
    await watched.list(target);
    await watched.file(target, "a.txt");
    expect(told.length).toBeGreaterThan(4);
    expect(new Set(told)).toEqual(new Set(["0"]));
  });
});
