/** STORY-26: a project with a story's folder cut from its feature's branch, and what is read of it as short lines. */
import { execFileSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FilePatch, FolderChanges } from "@featra/work-format";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

export const FEATURE = "feature/1-panes";
export const STORY = "featra/story-1-changes";

/** The list as one line a file: "status path +added -removed". */
export const rows = (c: FolderChanges) =>
  c.state === "files"
    ? c.files.map((f) => `${f.status} ${f.path} ${f.unshown ?? `+${f.added} -${f.removed}`}`)
    : [c.state === "unreadable" ? c.reason : c.state];
/** A file's lines as a diff shows them, each with its number on its own side. */
export const lines = (p: FilePatch) =>
  p.state === "lines"
    ? p.rounds.map((hunks) =>
        hunks.flatMap((h) =>
          h.lines.map(
            (l) => `${l.kind === "added" ? "+" : l.kind === "removed" ? "-" : " "}${l.new ?? l.old} ${l.text}`,
          ),
        ),
      )
    : p.state;

/** Keeps everyone from reading the file at `path`, as another program that holds it does; it can still be deleted. */
export const forbidReading = (path: string) =>
  process.platform === "win32"
    ? void execFileSync("icacls", [path, "/deny", "*S-1-1-0:(RD)"], { stdio: "ignore", windowsHide: true })
    : chmod(path, 0o000);

/** Makes `path` in `tree` a repository of its own that the one around it keeps as a submodule, at a commit made now. */
export async function submodule(repo: CardRepo, tree: string, path: string) {
  const dir = join(tree, path);
  await mkdir(dir, { recursive: true });
  repo.git(dir, "init", "-q");
  repo.git(dir, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "sub");
  repo.git(tree, "add", path);
  return repo.git(dir, "rev-parse", "HEAD");
}

/** The repository, and the story's folder in it, made from the feature's branch. */
export async function changesRepo() {
  const repo = await cardRepo();
  withIdentity(repo);
  const put = (path: string, text: string) => writeFile(join(repo.main, path), text);
  await put("a.txt", "one\ntwo\nthree\n");
  await put("gone.txt", "x\ny\n");
  await put("same.txt", "same\n");
  await put(".gitignore", "out/\n");
  repo.commit(repo.main, "base");
  repo.git(repo.main, "branch", FEATURE);
  return { repo, tree: repo.worktree(STORY, "story", FEATURE) };
}
