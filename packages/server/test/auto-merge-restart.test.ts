/**
 * What auto-merge does after a restart with a story that was ready to merge, whose card can't be read then as its folder
 * is missing or in the middle of a rebase (BUG-123). The real auto-merge, merge, scanner and watches, and real git and
 * files; the chat manager and the clock are faked.
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES, parseCard, recordEvidence, STOP_MESSAGES } from "@featra/work-format";
import { projectKey } from "../src/allowed-projects.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { createWorkWatches } from "../src/work-watch.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { halfRegister } from "./half-registered.ts";
import { bringBack, missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";
import { stops, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
let data: string;
beforeEach(async () => void (data = await mkdtemp(join(w.repo.root, "data-"))));

const start = () => autoMerge(undefined, data);
const away = () => join(w.repo.root, "away");
const file = () => join(data, "auto-merge.json");
const kept = async (): Promise<unknown> => JSON.parse(await readFile(file(), "utf8"));
const rebasing = () => stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
const STORY = () => ({ id: "STORY-1", into: FEATURE_BRANCH, head: m.tip(STORY_BRANCH) });

/** STORY-1 seen ready to merge but for its session, which is at work; then Featra closes and the session ends. */
async function readyThenClosed(ready = () => proven()) {
  await m.start({ remote: false });
  m.running = true;
  await ready();
  await settled(start());
  stopAll();
  m.running = false;
}
/** Some minutes of the app, where the clock and the scans go on. */
async function minutes(auto: ReturnType<typeof start>) {
  for (let i = 0; i < 4; i++) {
    await settled(auto);
    w.clock.advance(120_000);
  }
  await settled(auto);
}
/** Until STORY-1 merged and nothing is kept of it: a watcher may report what changed in its folder late. */
const merged = (auto: ReturnType<typeof start>) =>
  until(async () => {
    await minutes(auto);
    return isMerged(onFeature()) && Object.keys((await kept()) as object).length === 0;
  });
/** Until the watches know that no folder has STORY-1's branch: they may report that late too. */
const offBranchSeen = () =>
  until(async () => {
    const { trees } = (await w.watches.scan(w.repo.main))!.collected.git;
    return !trees.some((t) => t.branch === STORY_BRANCH);
  });
const told = (why: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: `${FEATURE_BRANCH}, on its own. ${why}` },
});

describe("after a restart, a story that was ready to merge", () => {
  it("is told of once while its folder is missing, and merges once it is back", async () => {
    await readyThenClosed();
    await move(w.tree, away());
    const auto = start();
    await minutes(auto);
    expect(m.notices).toEqual([told(missingForAgent(w.tree))]);
    await bringBack(away(), w.tree);
    await merged(auto);
    expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
    // Merged, so nothing is kept of it.
    expect(await kept()).toEqual({});
    stopAll();
  });

  it("is told of once while its folder is in the middle of a rebase, and merges once that is cancelled", async () => {
    await readyThenClosed();
    rebasing();
    await offBranchSeen();
    const auto = start();
    await minutes(auto);
    expect(m.notices).toEqual([told(UNFINISHED)]);
    w.repo.git(w.tree, "rebase", "--abort");
    await merged(auto);
    expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
    stopAll();
  });

  it("doesn't merge when it is no longer proven once its folder is back", async () => {
    await readyThenClosed();
    const card = parseCard(await w.repo.read(w.tree, "STORY-1"));
    await w.repo.write(w.tree, recordEvidence(card, "unverified", "system", w.clock.now().toISOString()));
    await move(w.tree, away());
    const auto = start();
    await minutes(auto);
    expect(m.notices).toEqual([told(missingForAgent(w.tree))]);
    await bringBack(away(), w.tree);
    // Its card, read again, isn't proven, so nothing is kept of it.
    await until(async () => (await minutes(auto), Object.keys((await kept()) as object).length === 0));
    expect(isMerged(onFeature())).toBe(false);
    stopAll();
  });
});

describe("after a restart, nothing is said of a story", () => {
  it.each([
    ["missing", () => move(w.tree, away())],
    ["in the middle of a rebase", async () => rebasing()],
  ])("that wasn't ready to merge while its folder is %s", async (_, take) => {
    await readyThenClosed(() => m.verified());
    await expect(stat(file())).rejects.toThrow("ENOENT");
    await take();
    await minutes(start());
    expect(m.notices).toEqual([]);
    expect(m.logs).toEqual([]);
    stopAll();
  });

  it("when the file is damaged", async () => {
    await readyThenClosed();
    await writeFile(file(), "{ not json");
    await move(w.tree, away());
    await minutes(start());
    expect(m.notices).toEqual([]);
    stopAll();
  });
});

describe("what is kept", () => {
  it("is which stories were ready, where, and is written only when that changes", async () => {
    await readyThenClosed();
    const history = parseCard(await w.repo.read(w.tree, "STORY-1")).history.length;
    expect(await kept()).toEqual({ [projectKey(w.repo.main)]: [{ ...STORY(), history }] });
    const before = await stat(file());
    m.running = true;
    const auto = start();
    await minutes(auto);
    m.chatsChanged();
    await settled(auto);
    // Each save replaces the file by a new one.
    expect((await stat(file())).mtimeMs).toBe(before.mtimeMs);
    stopAll();
  });

  it("stays while a Stop has the merge refused, also over a restart, and the story merges after it", async () => {
    await readyThenClosed();
    const before = await kept();
    const stopped = w.ending.stopping(w.repo.main, "STORY-1");
    const auto = start();
    await minutes(auto);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${STOP_MESSAGES.stopping("STORY-1")}`]);
    expect(await kept()).toEqual(before);
    stopAll();
    stopped();
    await minutes(start());
    expect(isMerged(onFeature())).toBe(true);
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["merged"]);
    stopAll();
  });

  it("stays while the project can't be read, and the story merges once it can", async () => {
    await readyThenClosed();
    const before = await kept();
    const half = await halfRegister(w.repo);
    // Its own watches, as after a restart: the world's still have the cards as last read.
    const scanner = createScanner(createRepoGit());
    const watches = createWorkWatches(scanner, () => {});
    const auto = autoMerge(undefined, data, undefined, undefined, watches.observe);
    await auto.idle();
    expect(await kept()).toEqual(before);
    await half.drop();
    await until(async () => (await watches.scan(w.repo.main), await minutes(auto), isMerged(onFeature())));
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
    watches.close();
    await scanner.close();
  });

  it("isn't a story that was refused where it is, so nothing is said of it once its folder is missing", async () => {
    await m.start({ remote: false });
    await proven();
    await writeFile(join(w.tree, "late.txt"), "not committed\n");
    await minutes(start());
    expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged"]);
    expect(await kept()).toEqual({});
    stopAll();
    m.notices.length = 0;
    await move(w.tree, away());
    await minutes(start());
    expect(m.notices).toEqual([]);
    stopAll();
  });

  it("is saved again after a save that failed, though the stories are the same", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    // Something in the way of the file, where the system refuses the write.
    await mkdir(`${file()}.tmp`);
    const auto = start();
    await minutes(auto);
    await expect(stat(file())).rejects.toThrow("ENOENT");
    const saying = () => m.logs.filter((l) => l.startsWith("The stories ready to merge weren't saved: "));
    expect(saying()).toHaveLength(1);
    await rm(`${file()}.tmp`, { recursive: true });
    m.chatsChanged();
    await settled(auto);
    expect(await kept()).toMatchObject({ [projectKey(w.repo.main)]: [STORY()] });
    expect(saying()).toHaveLength(1);
    stopAll();
  });

  it("goes when the project is removed from Featra, and stays when Featra closes", async () => {
    await readyThenClosed();
    expect(await kept()).not.toEqual({});
    m.running = true;
    const auto = start();
    await settled(auto);
    w.allowed.set([]);
    await auto.idle();
    expect(await kept()).toEqual({});
    stopAll();
  });

  it("goes when the story's branch is gone", async () => {
    await readyThenClosed();
    // Another folder is off its branch, so the story could be the one in it.
    w.repo.git(w.repo.main, "worktree", "add", "-q", "--detach", join(w.repo.root, "other"));
    w.repo.git(w.repo.main, "worktree", "remove", "--force", w.tree);
    await offBranchSeen();
    const auto = start();
    await settled(auto);
    expect(await kept()).not.toEqual({});
    w.repo.git(w.repo.main, "branch", "-q", "-D", STORY_BRANCH);
    await until(async () => (await settled(auto), Object.keys((await kept()) as object).length === 0));
    expect(m.notices).toEqual([]);
    stopAll();
  });
});

it("a merge Featra starts itself is refused for a story that isn't proven, which Merge by hand takes", async () => {
  await m.start({ remote: false });
  await m.verified();
  const tip = m.tip(FEATURE_BRANCH);
  await expect(m.merges.merge(w.repo.main, "STORY-1", { auto: true })).rejects.toThrow(
    MERGE_MESSAGES.notOnItsOwn("STORY-1"),
  );
  expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  await m.merges.merge(w.repo.main, "STORY-1");
  expect(isMerged(onFeature())).toBe(true);
});
