/**
 * STORY-26: a story's changes while its folder is off the story's branch, as during a rebase, through the server's API
 * as the window asks. Real services, chats, scan and git; only the agent and the timer between two reads are the test's.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOLDER_CHANGES_MESSAGES, type FolderChanges } from "@featra/work-format";
import { heldTimers } from "./held-timers.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";
import { until } from "./until.ts";

const FEATURE = "feature/2-delegation";
let w: StoryWorld;
let chat: string;
/** STORY-6's folder and branch, as its start made them. */
let tree: string;
let branch: string;

beforeEach(async () => {
  w = await storyWorld({ watched: true, github: { prTimers: heldTimers().timers } });
  ({ chat } = await w.spawnAs(await w.devLead(), "STORY-6"));
  const list = w.repo.git(w.repo.main, "worktree", "list", "--porcelain").split("\n\n");
  const at = list.find((t) => /refs\/heads\/.*story-6/i.test(t)) ?? "";
  tree = /^worktree (.+)$/m.exec(at)?.[1] ?? "";
  branch = /refs\/heads\/(.+)$/m.exec(at)?.[1] ?? "";
  await writeFile(join(tree, "mine.txt"), "mine\n");
  w.repo.commit(tree, "mine");
});
afterEach(() => w.close());

let n = 7000;
async function watch() {
  const watchId = n++;
  w.window.socket.send({ id: watchId, method: "changes.watch", params: { id: chat } });
  const first = await w.window.socket.next((f) => f.id === watchId);
  const now = () => {
    const pushed = w.window.socket.frames.filter((f) => f.event === "changes.view" && f.watch === watchId);
    return (pushed.at(-1)?.data ?? first.result) as FolderChanges;
  };
  return { now, stop: () => w.window.ask("work.unwatch", { watch: watchId }) };
}
const paths = (c: FolderChanges): unknown[] => (c.state === "files" ? c.files.map((f) => f.path) : [c]);
/** A rebase of the story onto its feature that stops at a conflict. */
async function rebase() {
  await w.repo.commitOn(
    FEATURE,
    async (t) => {
      await writeFile(join(t, "mine.txt"), "theirs\n");
      await writeFile(join(t, "theirs.txt"), "theirs\n");
    },
    "theirs",
  );
  expect(() => w.repo.git(tree, "rebase", "-q", FEATURE)).toThrow(/conflict|could not apply/i);
}

describe("a story's changes while git has its folder off the story's branch", () => {
  it("are listed during a rebase, without what the feature brings, and after it", async () => {
    await rebase();
    const { now, stop } = await watch();
    expect(now()).toMatchObject({ state: "files", scope: { kind: "story", branch: FEATURE } });
    expect(paths(now())).toContain("mine.txt");
    expect(paths(now())).not.toContain("theirs.txt");
    expect((await w.window.ask("changes.file", { id: chat, path: "mine.txt" })).result).toMatchObject({
      state: "lines",
    });
    await stop();
  });

  it("go on through a rebase that starts and ends while the pane is open", async () => {
    const { now, stop } = await watch();
    expect(paths(now())).toContain("mine.txt");
    await rebase();
    await until(() => JSON.stringify(now()).includes('"modified"'));
    await writeFile(join(tree, "mine.txt"), "both\n");
    w.repo.git(tree, "add", "-A");
    w.repo.git(tree, "-c", "core.editor=true", "rebase", "--continue");
    await stop();
    const after = await watch();
    expect(after.now()).toMatchObject({ state: "files" });
    expect(paths(after.now())).toContain("mine.txt");
    await after.stop();
  });

  it("are listed on a bare commit too, when it is the folder the story's chat works in", async () => {
    w.repo.git(tree, "checkout", "-q", "--detach");
    const { now, stop } = await watch();
    expect(paths(now())).toContain("mine.txt");
    expect((await w.window.ask("changes.file", { id: chat, path: "mine.txt" })).result).toMatchObject({
      state: "lines",
    });
    await stop();
  });

  it("are listed on a commit before or after the branch's own, as both are the story's work", async () => {
    await writeFile(join(tree, "more.txt"), "more\n");
    w.repo.commit(tree, "more");
    w.repo.git(tree, "checkout", "-q", "--detach", "HEAD~1");
    const before = await watch();
    expect(paths(before.now())).toContain("mine.txt");
    expect(paths(before.now())).not.toContain("more.txt");
    await before.stop();
    w.repo.git(tree, "checkout", "-q", "--detach", branch);
    await writeFile(join(tree, "on.txt"), "on\n");
    w.repo.commit(tree, "on");
    const after = await watch();
    expect(paths(after.now())).toEqual(expect.arrayContaining(["mine.txt", "more.txt", "on.txt"]));
    await after.stop();
  });

  it("aren't another story's or main's work, when that is what the folder is at", async () => {
    w.repo.git(w.repo.main, "branch", "featra/story-99-other", FEATURE);
    await w.repo.commitOn("featra/story-99-other", (t) => writeFile(join(t, "other.txt"), "other\n"), "other");
    w.repo.git(tree, "checkout", "-q", "--detach", "featra/story-99-other");
    const { now, stop } = await watch();
    const off = { state: "unreadable", reason: FOLDER_CHANGES_MESSAGES.offBranch };
    expect(now()).toEqual(off);
    // Back at the branch's own commit, it is the story's again.
    w.repo.git(tree, "checkout", "-q", "--detach", branch);
    await until(() => paths(now()).includes("mine.txt"));
    w.repo.git(tree, "checkout", "-q", "--detach", "main");
    await until(() => JSON.stringify(now()) === JSON.stringify(off));
    await stop();
  });

  it("are listed for a story without commits on its branch's own, and on no other's made from there", async () => {
    w.repo.git(tree, "checkout", "-q", "--detach", FEATURE);
    w.repo.git(tree, "branch", "-f", branch, FEATURE);
    await writeFile(join(tree, "loose.txt"), "loose\n");
    const { now, stop } = await watch();
    expect(paths(now())).toContain("loose.txt");
    w.repo.git(w.repo.main, "branch", "featra/story-99-other", FEATURE);
    await w.repo.commitOn("featra/story-99-other", (t) => writeFile(join(t, "other.txt"), "other\n"), "other");
    w.repo.git(tree, "checkout", "-q", "--detach", "featra/story-99-other");
    await until(() => JSON.stringify(now()).includes(FOLDER_CHANGES_MESSAGES.offBranch));
    await stop();
  });

  it("aren't said to be gone when the folder is on another branch, and come back with the story's", async () => {
    w.repo.git(tree, "checkout", "-q", "-b", "elsewhere");
    const { now, stop } = await watch();
    expect(now()).toEqual({ state: "unreadable", reason: FOLDER_CHANGES_MESSAGES.offBranch });
    w.repo.git(tree, "checkout", "-q", branch);
    await until(() => paths(now()).includes("mine.txt"));
    await stop();
  });
});
