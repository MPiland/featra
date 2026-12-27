/**
 * The command in a missing folder's message works as shown (BUG-107): run in the shell a terminal has here, it has git
 * forget that worktree, also when a character in the path means something to the shell. A real repository, git and shell.
 */
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { folderMissing, shellPath } from "../src/folder-missing.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { missing } from "./missing-folder.ts";
import { cleanGitEnv } from "./temp-folder.ts";

const WINDOWS = process.platform === "win32";
let repo: CardRepo;
beforeEach(async () => {
  repo = await cardRepo();
  repo.commit(repo.main, "start");
});
afterEach(() => repo.dispose());

/** Runs `command` as typed into a terminal opened in the repository. */
function typed(command: string) {
  const [shell, ...args] = WINDOWS ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command"] : ["sh", "-c"];
  execFileSync(shell, [...args, command], { cwd: repo.main, env: cleanGitEnv(), stdio: "pipe" });
}

describe("the command in a missing folder's message", () => {
  it.each(["plain", "with a space", "cost$five", "cost$five's", "tick`n"])("forgets the worktree %s", async (name) => {
    const folder = repo.worktree("topic", name);
    await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    typed(folderMissing(folder).split(", run: ")[1] ?? "");
    expect(repo.git(repo.main, "worktree", "list", "--porcelain")).not.toContain("branch refs/heads/topic");
  });

  it("is written as it was for a path no shell changes", () => {
    const folder = repo.worktree("topic", "it's plain");
    expect(folderMissing(folder)).toBe(missing(folder));
  });
});

describe("a path as a shell reads it unchanged", () => {
  it("is in single quotes in PowerShell when double ones would change it", () => {
    expect(shellPath("D:\\it's", "win32")).toBe(`"D:\\it's"`);
    expect(shellPath("D:\\a$b", "win32")).toBe("'D:\\a$b'");
    expect(shellPath("D:\\it's a$b", "win32")).toBe("'D:\\it''s a$b'");
    expect(shellPath("D:\\it’s “a”", "win32")).toBe("'D:\\it’’s “a”'");
  });

  it("is in single quotes in a POSIX shell when double ones would change it", () => {
    expect(shellPath("/it's", "linux")).toBe(`"/it's"`);
    expect(shellPath("/it's a$b", "darwin")).toBe(String.raw`'/it'\''s a$b'`);
    for (const path of ["/a`b", '/a"b', "/a!b", "/a\\b"]) expect(shellPath(path, "linux")).toBe(`'${path}'`);
  });
});
