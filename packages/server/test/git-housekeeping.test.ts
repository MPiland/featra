/**
 * BUG-75: the git the user waits on starts none of git's own housekeeping. After a fetch, commit or merge, git starts
 * `git maintenance run --auto`, which on Windows can't detach, so a merge waited for a whole gc when one was due. Real
 * git, the real `fetchTip` and `moveRefs`; git's own trace (GIT_TRACE, the platform's) says which commands it started,
 * so no test depends on gc being due or on how long anything takes.
 */
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_HOUSEKEEPING, withoutHousekeeping } from "../src/git-housekeeping.ts";
import { runGit, type Run } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { moveRefs } from "../src/own-commits.ts";
import { bareRemote } from "./bare-remote.ts";
import { cleanGitEnv, tempFolder } from "./temp-folder.ts";

const env = cleanGitEnv();
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let folder: Awaited<ReturnType<typeof tempFolder>>;
let repo: string;
let trace: string;

beforeEach(async () => {
  folder = await tempFolder();
  repo = join(folder.dir, "repo");
  const remote = bareRemote(join(folder.dir, "remote.git"));
  git(folder.dir, "init", "-q", "-b", "main", "repo");
  git(repo, "config", "user.name", "a");
  git(repo, "config", "user.email", "a@example.invalid");
  git(repo, "commit", "-q", "--allow-empty", "-m", "one");
  git(repo, "remote", "add", "origin", remote);
  git(repo, "push", "-q", "origin", "main");
  trace = join(folder.dir, "trace.txt");
  // Only the git under test is traced: the platform's own trace, written by git to this file.
  vi.stubEnv("GIT_TRACE", trace);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await folder.dispose();
});

/** What GIT_TRACE wrote, or "" when the traced git wrote nothing. */
const traced = () => readFile(trace, "utf8").catch(() => "");

/** The commands the traced git started for itself, as GIT_TRACE lists them. */
const started = async () =>
  (await traced())
    .split(/\r?\n/)
    .filter((line) => line.includes("trace: run_command:"))
    .map((line) => line.slice(line.indexOf("run_command:") + "run_command:".length).trim());

const housekeeping = (commands: string[]) => commands.filter((c) => /maintenance run|gc --auto/.test(c));

const run = (dir: string, args: string[]) => runGit("git", dir, args);

describe("git's housekeeping, kept out of the user's wait (BUG-75)", () => {
  it("a merge's fetch of a branch starts none", async () => {
    const tip = git(repo, "rev-parse", "main");
    expect(await createMergeGit().fetchTip(repo, "origin", "main")).toBe(tip);
    const commands = await started();
    expect(commands.some((c) => c.includes("upload-pack"))).toBe(true);
    expect(housekeeping(commands)).toEqual([]);
  });

  it("a commit and a fast-forward made through moveRefs start none", async () => {
    git(repo, "branch", "ahead");
    const committed = await moveRefs(run, repo, ["commit", "-q", "--allow-empty", "-m", "two"]);
    expect(committed.code).toBe(0);
    git(repo, "switch", "-q", "ahead");
    const forwarded = await moveRefs(run, repo, ["merge", "--ff-only", "--no-stat", "--quiet", "main"]);
    expect(forwarded.code).toBe(0);
    expect(git(repo, "rev-parse", "ahead")).toBe(git(repo, "rev-parse", "main"));
    // The trace holds both commands, so no housekeeping below means none was started, not that nothing was traced.
    const lines = await traced();
    expect(lines).toContain("built-in: git commit");
    expect(lines).toContain("built-in: git merge");
    expect(housekeeping(await started())).toEqual([]);
  });

  it("turns it off only for the commands that start it, after any -C", async () => {
    const seen: string[][] = [];
    const record = async (_dir: string, args: string[]): Promise<Run> => {
      seen.push(args);
      return { code: 0, stdout: "", stderr: "" };
    };
    await moveRefs(record, repo, ["update-ref", "refs/heads/x", "HEAD"]);
    await moveRefs(record, repo, ["-C", "sub", "commit", "-m", "m"]);
    expect(seen.filter((args) => !args.includes("--git-common-dir"))).toEqual([
      ["update-ref", "refs/heads/x", "HEAD"],
      [...NO_HOUSEKEEPING, "-C", "sub", "commit", "-m", "m"],
    ]);
    expect(withoutHousekeeping(["worktree", "remove", "--force", "f"])).toEqual(["worktree", "remove", "--force", "f"]);
  });
});
