/**
 * BUG-93: what keeps the look inside a story's folder safe. Anything it can't be sure of keeps the folder, and asking a
 * repository Featra doesn't own runs nothing of its. The real removal and real git; where a test makes git fail or
 * stall, only that one command is stood in for.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, chmod, mkdir, rename, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Git } from "../src/foreign-git.ts";
import { runGit } from "../src/git-run.ts";
import { findRepos } from "../src/nested-repos.ts";
import { nestedWork } from "../src/nested-work.ts";
import { removeWorktree, type RemovalOptions } from "../src/worktree-remove.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { remoteRepo } from "./nested-site.ts";

const WINDOWS = process.platform === "win32";
const real: Git = (root, args, options) => runGit("git", root, args, options);

let repo: CardRepo;
let folder: string;
let dir: string;
let url: string;
const remove = (git: Git = real, options?: RemovalOptions) => removeWorktree(git, repo.main, folder, options);
const kept = (named: string) => ({
  dropped: false,
  note: `The story's folder ${folder} is still there. It has work that may not be saved anywhere else: ${named}.`,
});
/** Whether `args` asks the nested repository `command`. */
const asks = (args: readonly string[], command: string) => args.includes("--git-dir") && args.includes(command);

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, ".gitignore"), ".claude/\n");
  repo.commit(repo.main, "start");
  folder = repo.worktree("story", "main/.claude/worktrees/story");
  dir = join(folder, ".claude", "nested");
  ({ url } = await remoteRepo(repo));
  repo.git(folder, "clone", "-q", url, dir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  return repo.dispose();
});

describe("a nested repository that can't be checked keeps the folder", () => {
  it("when a folder in it can't be read, which git only warns of", async () => {
    const shut = join(dir, "shut");
    await mkdir(shut);
    await writeFile(join(shut, "wip.txt"), "mine\n");
    const user = process.env.USERNAME ?? "";
    if (WINDOWS) execFileSync("icacls", [shut, "/deny", `${user}:(RD)`]);
    else await chmod(shut, 0o000);
    try {
      await expect(remove()).resolves.toEqual(
        kept(".claude/nested (couldn't be checked), .claude/nested/shut (couldn't be checked)"),
      );
    } finally {
      if (WINDOWS) execFileSync("icacls", [shut, "/remove:d", user]);
      else await chmod(shut, 0o700);
    }
  });

  it("when its settings can't be read, and asks it nothing more", async () => {
    const asked: string[][] = [];
    const git: Git = async (root, args, options) => {
      if (args.includes("--git-dir")) asked.push(args);
      return asks(args, "config") ? { code: 1, stdout: "", stderr: "" } : real(root, args, options);
    };
    await expect(remove(git)).resolves.toEqual(kept(".claude/nested (couldn't be checked)"));
    expect(asked).toHaveLength(1);
  });

  it.runIf(WINDOWS)("when its path is too long for Windows to start a program in", async () => {
    const deep = join(folder, ".claude", "d".repeat(80), "e".repeat(80), "f".repeat(80));
    await mkdir(deep, { recursive: true });
    await rename(dir, join(deep, "own"));
    const { dropped, note } = await remove();
    expect(dropped).toBe(false);
    expect(note).toMatch(/f{80}\/own \(couldn't be checked\)\.$/);
  });

  it("when git doesn't answer in time, and leaves no git running", async () => {
    const stop = new AbortController();
    let stalled: Promise<unknown> | undefined;
    const git: Git = (root, args, options) => {
      if (!asks(args, "status")) return real(root, args, options);
      // Waits for its input for ever.
      const run = real(repo.main, ["cat-file", "--batch"], options);
      stalled = run;
      stop.abort();
      return run;
    };
    await expect(nestedWork(git, folder, stop.signal)).resolves.toEqual([
      { path: ".claude/nested", what: null, key: "unknown" },
    ]);
    await expect(stalled).rejects.toMatchObject({ code: "ABORT_ERR" });
  });

  it("when time runs out on something that can't be stopped, such as a drive that doesn't answer", async () => {
    const stop = new AbortController();
    const git: Git = (root, args, options) => {
      if (!asks(args, "status")) return real(root, args, options);
      stop.abort();
      return new Promise(() => {});
    };
    await expect(nestedWork(git, folder, stop.signal)).resolves.toMatchObject([{ path: ".claude/nested", what: null }]);
  });

  it("when the time is up before every folder was looked in", async () => {
    await expect(findRepos(folder, AbortSignal.abort())).resolves.toMatchObject({ checkouts: [], whole: false });
    await expect(nestedWork(real, folder, AbortSignal.abort())).resolves.toEqual([
      { path: "the rest of it", what: null, key: "unread" },
    ]);
  });

  it("and a removal gives the look a time limit", async () => {
    const limits: unknown[] = [];
    await remove((root, args, options) => {
      if (args.includes("--git-dir")) limits.push(options?.signal);
      return real(root, args, options);
    });
    expect(limits.length).toBeGreaterThan(0);
    expect(limits.every((limit) => limit instanceof AbortSignal)).toBe(true);
  });

  it("of 10 seconds, after which what it didn't get to keeps the folder", async () => {
    const stop = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(stop.signal);
    const git: Git = (root, args, options) => {
      if (!asks(args, "status")) return real(root, args, options);
      stop.abort();
      return new Promise(() => {});
    };
    await expect(remove(git)).resolves.toEqual(kept(".claude/nested (couldn't be checked)"));
    expect(timeout.mock.calls).toEqual([[10_000]]);
  });
});

/** The environment and settings each of its gits ran with, once it has some that a guard must stop. */
async function askedWith(): Promise<Record<string, string>> {
  const seen: Record<string, string>[] = [];
  await remove((root, args, options) => {
    if (asks(args, "status")) seen.push(options?.env ?? {});
    return real(root, args, options);
  });
  expect(seen).toHaveLength(1);
  return seen[0] ?? {};
}
const inNested = (env: Record<string, string>, ...args: string[]) =>
  real(homedir(), ["--git-dir", join(dir, ".git"), "--work-tree", dir, ...args], { env });
const LET_FILES = { GIT_ALLOW_PROTOCOL: "file" };

describe("asking a nested repository", () => {
  it("starts git outside it, since Windows looks for the program in the folder it starts in first", async () => {
    const from = new Set<string>();
    await remove((root, args, options) => {
      if (args.includes("--git-dir")) from.add(root);
      return real(root, args, options);
    });
    expect([...from]).toEqual([homedir()]);
  });

  it("runs none of its hooks", async () => {
    await writeFile(join(dir, "wip.txt"), "mine\n");
    const env = await askedWith();
    const ran = join(repo.root, "ran-hook");
    const hook = join(dir, ".git", "hooks", "reference-transaction");
    await mkdir(join(dir, ".git", "hooks"), { recursive: true });
    await writeFile(hook, `#!/bin/sh\ntouch "${ran.replaceAll("\\", "/")}"\n`);
    await chmod(hook, 0o755);
    // What Featra was started with comes before any other setting.
    vi.stubEnv("GIT_CONFIG_PARAMETERS", `'core.hooksPath'='${join(dir, ".git", "hooks").replaceAll("\\", "/")}'`);
    // No question it asks has a hook today, so one that has is asked the same way.
    expect((await inNested(env, "update-ref", "refs/heads/x", "HEAD")).code).toBe(0);
    expect(existsSync(ran)).toBe(false);
    expect((await inNested({}, "update-ref", "refs/heads/y", "HEAD")).code).toBe(0);
    expect(existsSync(ran)).toBe(true);
  });

  it("reaches no remote, by itself or for a commit or file it lacks", async () => {
    await writeFile(join(dir, "wip.txt"), "mine\n");
    const env = await askedWith();
    expect((await inNested(env, "ls-remote", "origin")).code).not.toBe(0);
    expect((await inNested({}, "ls-remote", "origin")).code).toBe(0);

    const up = join(repo.root, "up");
    repo.git(up, "config", "uploadpack.allowFilter", "true");
    repo.git(up, "config", "uploadpack.allowAnySHA1InWant", "true");
    const file = repo.git(up, "rev-parse", "main:a.txt");
    const partial = join(repo.root, "partial");
    repo.git(repo.root, "clone", "-q", "--no-checkout", "--filter=blob:none", url, partial);
    const read = (more: Record<string, string>) =>
      real(homedir(), ["--git-dir", join(partial, ".git"), "cat-file", "-p", file], { env: more });
    expect((await read({ ...env, ...LET_FILES })).code).not.toBe(0);
    expect((await read(LET_FILES)).code).toBe(0);
  });

  it("keeps the settings Featra was started with, and its own win over them", async () => {
    await writeFile(join(dir, "wip.txt"), "mine\n");
    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    for (const [i, key, value] of [
      [0, "user.name", "From outside"],
      [1, "core.fsmonitor", "true"],
    ] as const) {
      vi.stubEnv(`GIT_CONFIG_KEY_${i}`, key);
      vi.stubEnv(`GIT_CONFIG_VALUE_${i}`, value);
    }
    const env = await askedWith();
    expect((await inNested(env, "config", "user.name")).stdout).toBe("From outside\n");
    expect((await inNested(env, "config", "core.fsmonitor")).stdout).toBe("false\n");
  });

  it("runs no filter when Featra was started with GIT_CONFIG naming another file (BUG-98)", async () => {
    const ran = join(repo.root, "ran-unseen");
    repo.git(dir, "config", "filter.p.clean", `sh -c 'touch "${ran.replaceAll("\\", "/")}"; cat'`);
    await writeFile(join(dir, ".git", "info", "attributes"), "a.txt filter=p\n");
    await utimes(join(dir, "a.txt"), 1, 1);
    await writeFile(join(dir, "wip.txt"), "mine\n");
    const other = join(repo.root, "other-config");
    await writeFile(other, "[user]\n\tname = Other\n");
    vi.stubEnv("GIT_CONFIG", other);
    await expect(remove()).resolves.toEqual(kept(".claude/nested (1 file)"));
    expect(existsSync(ran)).toBe(false);
    await runGit("git", dir, ["status", "--porcelain"]);
    expect(existsSync(ran)).toBe(true);
  });

  it("runs no filter that has no name", async () => {
    const ran = join(repo.root, "ran-nameless");
    const program = `sh -c 'touch "${ran.replaceAll("\\", "/")}"; cat'`;
    await appendFile(join(dir, ".git", "config"), `[filter ""]\n\tclean = ${JSON.stringify(program)}\n`);
    await writeFile(join(dir, ".git", "info", "attributes"), "a.txt filter=\n");
    await utimes(join(dir, "a.txt"), 1, 1);
    await writeFile(join(dir, "wip.txt"), "mine\n");
    await expect(remove()).resolves.toEqual(kept(".claude/nested (1 file)"));
    expect(existsSync(ran)).toBe(false);
    await runGit("git", dir, ["status", "--porcelain"]);
    expect(existsSync(ran)).toBe(true);
  });
});

describe("work the user let go", () => {
  it("goes as it was then, and keeps the folder once it changed", async () => {
    await writeFile(join(dir, "wip.txt"), "mine\n");
    const mayLose = await nestedWork(real, folder);
    await writeFile(join(dir, "more.txt"), "mine\n");
    await expect(remove(real, { mayLose })).resolves.toEqual(kept(".claude/nested (2 files)"));
    await expect(remove(real, { mayLose: await nestedWork(real, folder) })).resolves.toEqual({
      dropped: true,
      note: null,
    });
  });
});
