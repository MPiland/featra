import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeWhenAppsClosed } from "./temp-dirs.ts";
import { newCard, serializeCard } from "@featra/work-format";

/** Shared by the draft journeys (STORY-8, 49, 50): a real git project to draft into, and its card files. */
const env = (() => {
  const e: Record<string, string | undefined> = { ...process.env };
  for (const key of Object.keys(e)) if (key.startsWith("GIT_")) delete e[key];
  return {
    ...e,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
})();
const run = (cwd: string, args: string[]) =>
  execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
/**
 * Runs git in `cwd` for a step that may fail, as a poll's read before the app has written: null when it fails, with
 * nothing more run. A step that shouldn't fail uses `git`.
 */
export const tryGit = (cwd: string, ...args: string[]): string | null => {
  try {
    return run(cwd, args);
  } catch {
    return null;
  }
};
const said = (cwd: string, args: string[]) => tryGit(cwd, ...args) ?? `git ${args[0]} failed`;
const LOG = "--format=%h %gd %gs | %an %ad %s";

/**
 * What moved `cwd`'s branches, for a git step that failed (BUG-72): the reflogs of HEAD and of its branch (none on a
 * detached HEAD), the latest commits on every ref with their authors, times and messages, and every ref. The app
 * commits on its own too.
 */
export function whatMoved(cwd: string): string {
  const branch = tryGit(cwd, "symbolic-ref", "-q", "HEAD");
  return [
    said(cwd, ["reflog", "--date=iso-strict", LOG, "-12", "HEAD"]),
    branch ? said(cwd, ["reflog", "show", "--date=iso-strict", LOG, "-12", branch]) : "HEAD is detached",
    said(cwd, ["log", "--all", "--date=iso-strict", "--format=%h %an %ad %s", "-12"]),
    said(cwd, ["for-each-ref", "--format=%(refname) %(objectname:short) %(subject)"]),
  ].join("\n\n");
}

/** Runs git in `cwd`; when it fails, its error also says what moved the branches (`tryGit` for a step that may fail). */
export const git = (cwd: string, ...args: string[]) => {
  try {
    return run(cwd, args);
  } catch (err) {
    if (err instanceof Error) err.message += `\n\nWhat moved the branches:\n${whatMoved(cwd)}`;
    throw err;
  }
};

/**
 * A project in git with one finished feature, so the draft's IDs are the next ones; with `firstFeature` false, a project
 * with no feature yet, whose draft is its first (STORY-25's proof question). `folder` is added to its folder's name.
 */
export async function project(config = "version: 1\n", { firstFeature = true, folder = "" } = {}) {
  const dir = await realpath(await mkdtemp(`${join(tmpdir(), "featra-draft-e2e-")}${folder}`));
  await mkdir(join(dir, ".featra", "cards"), { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "core.autocrlf", "false");
  // The app commits as this repository's own user (Approve, STORY-51), not as the test process.
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.invalid");
  git(dir, "config", "commit.gpgsign", "false");
  await writeFile(join(dir, ".featra", "config.yaml"), config);
  if (firstFeature) await writeFirst(dir);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "plan");
  return { dir, dispose: () => removeWhenAppsClosed(dir) };
}

async function writeFirst(dir: string) {
  const first = newCard(
    { id: "FEAT-1", type: "feature", title: "First", status: "done" },
    "user",
    "2026-11-01T00:00:00Z",
  );
  await writeFile(join(dir, ".featra", "cards", "FEAT-1-first.md"), serializeCard(first), "utf8");
}

/** A card's file as the owner has it on disk. */
export async function cardFile(dir: string, id: string) {
  const cards = join(dir, ".featra", "cards");
  const name = (await readdir(cards)).find((f) => f.startsWith(`${id}-`)) ?? "";
  return readFile(join(cards, name), "utf8");
}
