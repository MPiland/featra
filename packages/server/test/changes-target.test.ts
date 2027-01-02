/** STORY-26: which folder, branch or merge a chat's changes are read from, as the real scan of a repository has it. */
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { appendHistory, FOLDER_CHANGES_MESSAGES, type ChatSummary } from "@featra/work-format";
import { createChangesGit } from "../src/changes-git.ts";
import { resolveTarget, storyChatOf, storyTarget } from "../src/changes-target.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, T0, withIdentity, type CardRepo } from "./card-repo.ts";

const FEATURE = "feature/1-panes";
const STORY = "featra/story-1-changes";
let repo: CardRepo;
const git = createChangesGit({});
const scanner = createScanner(createRepoGit());
const target = async (id = "STORY-1") => storyTarget(await scanner.scan(repo.main), id);
const story = (branch: string | null = null) => card("STORY-1", "story", "FEAT-1", "Ready", { branch });

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "In Progress"));
  await repo.write(repo.main, story());
  repo.commit(repo.main, "plan");
});
afterEach(async () => {
  await scanner.close();
  await repo.dispose();
});

it("waits for a story whose folder isn't made yet, and reads it against its feature's branch once it is", async () => {
  repo.git(repo.main, "branch", FEATURE);
  expect(await target()).toEqual({ kind: "waiting" });
  const dir = repo.worktree(STORY, "story", FEATURE);
  expect(await target()).toMatchObject({ kind: "folder", from: FEATURE });
  const at = await target();
  expect(at.kind === "folder" && resolve(at.dir)).toBe(resolve(dir));
});

it("compares with the base branch when the feature has no branch of its own", async () => {
  repo.worktree(STORY, "story");
  expect(await target()).toMatchObject({ kind: "folder", from: "main" });
});

it("says a story's folder is missing, that it is gone, or that there is no such story", async () => {
  const dir = repo.worktree(STORY, "story");
  await repo.write(dir, story(STORY));
  repo.commit(dir, "branch");
  await rm(dir, { recursive: true, force: true });
  const missing = await target();
  expect(missing).toMatchObject({ kind: "unreadable" });
  expect(missing.kind === "unreadable" && missing.reason).toContain("is missing");
  await repo.write(repo.main, story(STORY));
  repo.git(repo.main, "worktree", "prune");
  expect(await target()).toEqual({ kind: "unreadable", reason: FOLDER_CHANGES_MESSAGES.folderGone });
  expect(await target("STORY-9")).toEqual({ kind: "unreadable", reason: FOLDER_CHANGES_MESSAGES.noStory });
});

it("finds a story's folder on a bare commit by git's own search, or by where its chat works", async () => {
  const resolved = async (cwd?: string) => resolveTarget(await scanner.scan(repo.main), "STORY-1", cwd, git);
  await repo.write(repo.main, story(STORY));
  repo.commit(repo.main, "branch");
  repo.git(repo.main, "branch", STORY);
  expect(await resolved()).toEqual({ kind: "unreadable", reason: FOLDER_CHANGES_MESSAGES.folderGone });
  const dir = repo.worktree("other", "other");
  // The project folder is never the story's, wherever the chat works.
  expect(await resolved(repo.main)).toEqual({ kind: "unreadable", reason: FOLDER_CHANGES_MESSAGES.folderGone });
  // Nobody can tell whose a folder on a bare commit is, unless the story's chat works there.
  repo.git(dir, "checkout", "-q", "--detach");
  expect(await resolved()).toEqual({ kind: "unreadable", reason: FOLDER_CHANGES_MESSAGES.offBranch });
  const found = await resolved(dir);
  expect(found.kind === "folder" && resolve(found.dir)).toBe(resolve(dir));
  // A search for the commit that broke something leaves the branch's name.
  repo.git(dir, "checkout", "-q", STORY);
  await repo.write(dir, story(STORY));
  repo.git(dir, "commit", "-q", "--allow-empty", "-m", "one");
  repo.git(dir, "commit", "-q", "--allow-empty", "-m", "two");
  repo.git(dir, "bisect", "start", "HEAD", "HEAD~2");
  expect(await resolved()).toMatchObject({ kind: "folder", from: "main" });
});

it("takes a bare commit for the story's only when it is its branch's work, and no other branch's", async () => {
  repo.git(repo.main, "branch", FEATURE);
  const dir = repo.worktree(STORY, "story", FEATURE);
  const add = (message: string) => {
    repo.git(dir, "commit", "-q", "--allow-empty", "-m", message);
    return repo.git(dir, "rev-parse", "HEAD");
  };
  const cut = repo.git(dir, "rev-parse", "HEAD");
  const first = add("first");
  const tip = add("tip");
  repo.git(dir, "checkout", "-q", "--detach");
  const loose = add("loose");
  repo.git(dir, "branch", "stacked");
  repo.git(dir, "checkout", "-q", "stacked");
  const stacked = add("stacked");
  repo.git(dir, "checkout", "-q", "--detach", cut);
  const beside = add("beside");
  const is = (head: string, at = tip) => git.isWorkOf(dir, head, STORY, at, FEATURE);
  expect(await is(tip)).toBe(true);
  expect(await is(first)).toBe(true);
  expect(await is(cut)).toBe(false);
  expect(await is(beside)).toBe(false);
  // Another branch went on from the story's: that is its work, until the branch is gone.
  expect(await is(loose)).toBe(false);
  expect(await is(stacked)).toBe(false);
  repo.git(dir, "branch", "-D", "stacked");
  expect(await is(loose)).toBe(true);
  // As GitHub has the story's own branch, and as it has another.
  repo.git(dir, "update-ref", `refs/remotes/origin/${STORY}`, loose);
  expect(await is(loose)).toBe(true);
  repo.git(dir, "update-ref", "refs/remotes/origin/other", loose);
  expect(await is(loose)).toBe(false);
  // A story without commits is where its feature is.
  expect(await is(cut, cut)).toBe(true);
  expect(await is(beside, cut)).toBe(true);
});

it("reads a merged story from its feature's branch, and from the base once that is gone", async () => {
  const merged = appendHistory(story(STORY), { at: T0, field: "merged", from: STORY, to: FEATURE, by: "system" });
  await repo.write(repo.main, merged);
  repo.commit(repo.main, "merged");
  expect(await target()).toMatchObject({ kind: "merged", into: "main", feature: false });
  repo.git(repo.main, "branch", FEATURE);
  const tip = repo.git(repo.main, "rev-parse", FEATURE);
  expect(await target()).toMatchObject({ kind: "merged", into: FEATURE, feature: true, tip, story: { id: "STORY-1" } });
});

it("takes a subagent's story from the session that started it, and none for any other chat", () => {
  const chats = [
    { id: "lead" },
    { id: "session", story: { id: "STORY-1" } },
    { id: "helper", subagent: { parent: "session" } },
    { id: "scout", subagent: { parent: "lead" } },
  ] as unknown as ChatSummary[];
  expect(["lead", "session", "helper", "scout", "nobody"].map((id) => storyChatOf(chats, id)?.story ?? null)).toEqual([
    null,
    "STORY-1",
    "STORY-1",
    null,
    null,
  ]);
});
