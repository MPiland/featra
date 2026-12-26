/**
 * BUG-98: a drive that doesn't answer while Featra looks inside a story's folder, which can't be stopped as git can.
 * The real look and real git; only the file system is stood in for, for the paths that name such a drive.
 */
import type * as FileSystem from "node:fs/promises";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runGit } from "../src/git-run.ts";
import { findRepos } from "../src/nested-repos.ts";
import { nestedWork } from "../src/nested-work.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

const drive = vi.hoisted(() => {
  const state = { stop: new AbortController(), answer: async () => {} };
  /** `ask`, but never answering for a path on the drive; the time is up as it is asked. */
  const waits = <T extends (...args: never[]) => unknown>(ask: T) =>
    ((...args: Parameters<T>) => {
      if (!String(args[0]).includes("no-answer")) return ask(...args);
      state.stop.abort();
      return new Promise((answer) => {
        state.answer = async () => {
          const got = await ask(...args);
          answer(got);
        };
      });
    }) as T;
  return { state, waits };
});

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof FileSystem>();
  return { ...fs, readdir: drive.waits(fs.readdir), realpath: drive.waits(fs.realpath) };
});

let repo: CardRepo;
let folder: string;
const look = () =>
  nestedWork((root, args, options) => runGit("git", root, args, options), folder, drive.state.stop.signal);

beforeEach(async () => {
  drive.state.stop = new AbortController();
  repo = await cardRepo();
  withIdentity(repo);
  repo.commit(repo.main, "start");
  folder = repo.worktree("story", "story");
});
afterEach(() => repo.dispose());

it("isn't waited for as the folders are looked in, and what was found by then is named", async () => {
  await mkdir(join(folder, "own", "no-answer"), { recursive: true });
  repo.git(join(folder, "own"), "init", "-q");
  await expect(look()).resolves.toEqual([
    { path: "own", what: null, key: "unknown" },
    { path: "the rest of it", what: null, key: "unread" },
  ]);
});

it("isn't waited for when a worktree in the folder names a repository there", async () => {
  await mkdir(join(folder, "tree"));
  await writeFile(join(folder, "tree", ".git"), `gitdir: ${join(repo.root, "no-answer", "worktrees", "tree")}\n`);
  await expect(look()).resolves.toEqual([
    { path: "the rest of it", what: null, key: "unread" },
    { path: "tree", what: null, key: "unknown" },
  ]);
});

it("changes nothing in what was found by then when it answers after all", async () => {
  const late = join(folder, "no-answer");
  await mkdir(late);
  repo.git(late, "init", "-q", "--bare");
  const found = await findRepos(folder, drive.state.stop.signal);
  const by = structuredClone(found);
  await drive.state.answer();
  // Whatever waited for that answer has run by the next turn of the event loop.
  await new Promise((next) => {
    setImmediate(next);
  });
  expect(found).toEqual(by);
});
