/**
 * The command in a missing folder's message works as shown (BUG-107): run in the shell a terminal has here, it has git
 * forget that worktree, also when a character in the path means something to the shell. A real repository, git and shell.
 */
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { featureFolderWait } from "../src/feature-folder.ts";
import { FolderMissing, folderMissing, saysMissing, shellPath } from "../src/folder-missing.ts";
import { card, cardPath, cardRepo, type CardRepo } from "./card-repo.ts";
import { missing, missingForAgent } from "./missing-folder.ts";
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

/** The worktree of `topic` in `name`, its folder deleted, as `git worktree lock` left it when `locked`. */
async function gone(name: string, locked = false) {
  const folder = repo.worktree("topic", name);
  if (locked) repo.git(repo.main, "worktree", "lock", folder);
  await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  return folder;
}
const listed = () => repo.git(repo.main, "worktree", "list", "--porcelain");

/** The commands of `message`, as the user reads them, each on its own. */
const commandsOf = (message: string) => (message.split(", run: ")[1] ?? "").split(", then run: ");

describe("a missing folder that somebody locked (BUG-144)", () => {
  it.each(["plain", "with a space", "cost$five's"])("is forgotten by the steps for the worktree %s", async (name) => {
    const steps = commandsOf(folderMissing(await gone(name, true), repo.main));
    expect(steps.map((s) => s.split(" ").slice(0, 3).join(" "))).toEqual([
      "git worktree unlock",
      "git worktree remove",
    ]);
    for (const step of steps) typed(step);
    expect(listed()).not.toContain("branch refs/heads/topic");
  });

  it("says so wherever in the repository it is asked from", async () => {
    const beside = repo.worktree("beside", "beside");
    const folder = await gone("topic", true);
    const says = `The folder ${folder} is missing. Bring it back, or if it's gone for good, run: git worktree unlock "${folder}", then run: git worktree remove "${folder}"`;
    for (const from of [repo.main, beside]) expect(folderMissing(folder, from)).toBe(says);
  });

  it("is told an agent without the steps, and is known in what was told before it was locked", async () => {
    const folder = await gone("topic", true);
    expect(new FolderMissing(folder, repo.main).forAgent).toBe(missingForAgent(folder));
    for (const told of [missing(folder), folderMissing(folder, repo.main)])
      expect(saysMissing(told, folder)).toBe(true);
    expect(saysMissing(missing(`${folder}-2`), folder)).toBe(false);
  });

  it("says so to the user whose story waits for its feature's folder", async () => {
    const folder = await gone("topic", true);
    const feature = card("FEAT-1", "feature", null, "active");
    const wait = featureFolderWait({ folder, repo: repo.main, id: "FEAT-1", path: cardPath("FEAT-1"), card: feature });
    expect([wait.message, wait.forAgent]).toEqual([folderMissing(folder, repo.main), missingForAgent(folder)]);
    expect(wait.message).toContain("git worktree unlock");
  });

  it("isn't mistaken for another one that is locked", async () => {
    repo.git(repo.main, "worktree", "lock", repo.worktree("beside", "topic-2"));
    const folder = await gone("topic");
    expect(folderMissing(folder, repo.main)).toBe(missing(folder));
  });
});

describe("the command in a missing folder's message", () => {
  it.each(["plain", "with a space", "cost$five", "cost$five's", "tick`n"])("forgets the worktree %s", async (name) => {
    typed(folderMissing(await gone(name), repo.main).split(", run: ")[1] ?? "");
    expect(listed()).not.toContain("branch refs/heads/topic");
  });

  it("is written as it was for a path no shell changes", () => {
    const folder = repo.worktree("topic", "it's plain");
    expect(folderMissing(folder, repo.main)).toBe(missing(folder));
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
