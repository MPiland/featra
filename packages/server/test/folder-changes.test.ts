/**
 * STORY-26 through the server's API, as the window asks: what each chat's folder changed, followed while it is watched.
 * Real services, chats, scan, git and files; only the agent and the timer between two reads are the test's own.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendHistory,
  FOLDER_CHANGES_MESSAGES,
  mergeCommitMessage,
  type ChatSummary,
  type FolderChanges,
} from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { createFolderChanges, FOLLOW_MS, REST } from "../src/folder-changes.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";
import { gate } from "./gate.ts";
import { heldTimers } from "./held-timers.ts";
import { until } from "./until.ts";

const rows = (c: unknown) => {
  const changes = c as FolderChanges;
  return changes.state === "files"
    ? changes.files.map((f) => `${f.status} ${f.path} +${f.added} -${f.removed}`)
    : [changes.state];
};

describe("changes.watch", () => {
  let held: ReturnType<typeof heldTimers>;
  let w: StoryWorld;
  beforeEach(async () => {
    held = heldTimers();
    w = await storyWorld({ watched: true, github: { prTimers: held.timers } });
  });
  afterEach(() => w.close());

  let n = 5000;
  /** A watch as the pane makes one: its answer, and what it was pushed. */
  async function watch(id: string) {
    const watchId = n++;
    w.window.socket.send({ id: watchId, method: "changes.watch", params: { id } });
    const first = await w.window.socket.next((f) => f.id === watchId);
    const pushed = () =>
      w.window.socket.frames.filter((f) => f.event === "changes.view" && f.watch === watchId).map((f) => f.data);
    return { first, pushed, stop: () => w.window.ask("work.unwatch", { watch: watchId }) };
  }
  /** STORY-6's folder and branch, as its start made them. */
  const story = () => {
    const list = w.repo.git(w.repo.main, "worktree", "list", "--porcelain").split("\n\n");
    const at = list.find((t) => /refs\/heads\/.*story-6/i.test(t)) ?? "";
    return { tree: /^worktree (.+)$/m.exec(at)?.[1] ?? "", branch: /refs\/heads\/(.+)$/m.exec(at)?.[1] ?? "" };
  };

  it("follows a story's folder: its agent's edits, new files and commits, until the watch ends", async () => {
    const lead = await w.devLead();
    const { chat } = await w.spawnAs(lead, "STORY-6");
    const { tree } = story();
    const started = await watch(chat);
    expect(started.first.result).toMatchObject({ state: "files", scope: { kind: "story" } });
    const card = rows(started.first.result);

    await writeFile(join(tree, "made.ts"), "one\ntwo\n");
    await held.tick();
    await until(() => started.pushed().length === 1);
    expect(rows(started.pushed()[0])).toEqual([...card, "added made.ts +2 -0"]);

    // Nothing changed: nothing is said. The same counts with other words is a change.
    await held.tick();
    await writeFile(join(tree, "made.ts"), "one\nTWO!\n");
    await held.tick();
    await until(() => started.pushed().length === 2);
    expect(rows(started.pushed()[1])).toEqual([...card, "added made.ts +2 -0"]);
    expect((await w.window.ask("changes.file", { id: chat, path: "made.ts" })).result).toMatchObject({
      state: "lines",
      rounds: [[{ lines: [{ text: "one" }, { text: "TWO!" }] }]],
    });

    await until(() => held.waits.length === 1);
    await started.stop();
    expect(held.waits).toEqual([]);
  });

  it("ends with Featra: the agents are told first, then nothing is read or said, though panes are open (BUG-153)", async () => {
    const lead = await w.runningLead();
    const { chat, run } = await w.spawnAs(lead, "STORY-6");
    const open = [await watch(lead.id), await watch(chat)];
    await until(() => held.waits.length === 2);
    const due = [...held.waits];
    await writeFile(join(story().tree, "late.ts"), "late\n");
    await writeFile(join(w.dir, "late.txt"), "late\n");

    const closed = w.services.close();
    expect([lead.run.ended, run.ended]).toEqual([true, true]);
    expect(held.waits).toEqual([]);
    for (const wait of due) await wait.run();
    await closed;
    expect(held.waits).toEqual([]);
    expect(open.map((pane) => pane.pushed())).toEqual([[], []]);
    expect(w.logged.filter((line) => line.startsWith("Couldn't"))).toEqual([]);
  });

  it("shows a project chat what isn't committed in the project folder", async () => {
    const lead = await w.devLead();
    await writeFile(join(w.dir, "loose.txt"), "x\n");
    const { first, stop } = await watch(lead.id);
    expect(first.result).toMatchObject({ state: "files", scope: { kind: "project" } });
    expect(rows(first.result)).toContain("added loose.txt +1 -0");
    await stop();
  });

  it("moves to what was merged once the story is", async () => {
    const lead = await w.devLead();
    const { chat } = await w.spawnAs(lead, "STORY-6");
    const { tree, branch } = story();
    const card = await w.card("STORY-6", tree);
    await writeFile(join(tree, "made.ts"), "one\n");
    w.repo.commit(tree, "work");
    const { pushed, stop } = await watch(chat);
    // As the merge leaves it: the branch in the feature's, the merge on the card, the folder gone.
    const feature = "feature/2-delegation";
    await w.repo.commitOn(
      feature,
      async (t) => void w.repo.git(t, "merge", "-q", "--no-ff", "--no-commit", branch),
      mergeCommitMessage(card),
    );
    const at = "2026-11-10T12:00:00Z";
    await w.repo.commitOn(
      feature,
      (t) => w.repo.write(t, appendHistory(card, { at, field: "merged", from: branch, to: feature, by: "system" })),
      "merged",
    );
    w.repo.git(w.repo.main, "worktree", "remove", "--force", tree);
    await until(() =>
      pushed().some((c) => (c as FolderChanges).state === "files" && JSON.stringify(c).includes('"merged"')),
    );
    expect(rows(pushed().at(-1))).toContain("added made.ts +1 -0");
    expect((await w.window.ask("changes.file", { id: chat, path: "made.ts" })).result).toMatchObject({
      state: "lines",
      rounds: [[{ lines: [{ kind: "added", text: "one", new: 1 }] }]],
    });
    await stop();
  });

  it("reads what was merged again when its first read fails", async () => {
    const lead = await w.devLead();
    const { chat } = await w.spawnAs(lead, "STORY-6");
    const { tree, branch } = story();
    const card = await w.card("STORY-6", tree);
    await writeFile(join(tree, "made.ts"), "one\n");
    w.repo.commit(tree, "work");
    const feature = "feature/2-delegation";
    await w.repo.commitOn(
      feature,
      async (t) => void w.repo.git(t, "merge", "-q", "--no-ff", "--no-commit", branch),
      mergeCommitMessage(card),
    );
    const at = "2026-11-10T12:00:00Z";
    await w.repo.commitOn(
      feature,
      (t) => w.repo.write(t, appendHistory(card, { at, field: "merged", from: branch, to: feature, by: "system" })),
      "merged",
    );
    w.repo.git(w.repo.main, "worktree", "remove", "--force", tree);
    // Git refuses every read of the history while this is no number.
    const setting = (value: string) => w.repo.git(w.repo.main, "config", "core.abbrev", value);
    const before = await w.window.ask("changes.file", { id: chat, path: "made.ts" });
    expect(before.result).toMatchObject({ state: "lines" });
    setting("nonsense");
    const { first, pushed, stop } = await watch(chat);
    expect(first.result).toMatchObject({ state: "unreadable" });
    w.repo.git(w.repo.main, "config", "--file", join(w.repo.main, ".git", "config"), "--unset", "core.abbrev");
    await held.tick();
    await until(() => pushed().length === 1);
    expect(rows(pushed()[0])).toContain("added made.ts +1 -0");
    // A merge doesn't change: once it is read, it isn't read again.
    expect(held.waits).toEqual([]);
    await stop();
  });

  it("refuses a chat it doesn't know, and a path that is no text", async () => {
    expect(await w.window.ask("changes.watch", { id: "nobody" })).toMatchObject({ ok: false });
    const lead = await w.devLead();
    expect(await w.window.ask("changes.file", { id: lead.id })).toMatchObject({ ok: false });
    expect(await w.window.ask("changes.file", { id: lead.id, path: "a\0b" })).toMatchObject({ ok: false });
    expect(await w.window.ask("changes.file", { id: lead.id, path: "../x" })).toMatchObject({ ok: false });
  });
});

/** No scan is asked for: a chat without a story needs none. */
const noScan = () => Promise.reject(new Error("not a story"));
const notAStory = { observe: noScan, shown: noScan, fresh: noScan };

describe("how often it reads", () => {
  let repo: CardRepo;
  beforeEach(async () => {
    repo = await cardRepo();
    withIdentity(repo);
    repo.commit(repo.main, "base");
  });
  afterEach(() => repo.dispose());

  /** The service on the project folder of a chat, with a clock that each git moves on by `cost` ms. */
  function following(cost = 0) {
    const held = heldTimers();
    const logs: string[] = [];
    let time = 0;
    const git = { runs: 0, fail: 0 };
    const service = createFolderChanges({
      watches: notAStory,
      chats: { dirOf: () => repo.main, list: () => [{ id: "c" }] as unknown as ChatSummary[], info: () => null },
      timers: held.timers,
      isOpen: () => open.now,
      log: (message) => void logs.push(message),
      clock: () => time,
      gitRun: async (...args) => {
        git.runs += 1;
        time += cost;
        if (git.fail > 0) throw new Error("busy");
        return runGit(...args);
      },
    });
    const open = { now: true };
    return { held, logs, git, service, open };
  }

  it("slows down while nothing changes, and is quick again after a change", async () => {
    const { held, service } = following();
    const heard: FolderChanges[] = [];
    const { stop } = await service.watch("c", (c) => heard.push(c));
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      waits.push(held.waits[0]?.ms ?? 0);
      await held.tick();
    }
    expect(waits.map((ms) => ms / FOLLOW_MS)).toEqual([1, 2, 3, 4, 5, 5]);
    expect(heard).toEqual([]);
    await writeFile(join(repo.main, "a.txt"), "a\n");
    await held.tick();
    expect(heard).toHaveLength(1);
    expect(held.waits[0]?.ms).toBe(FOLLOW_MS);
    stop();
  });

  it("rests several times as long as a read takes, so a big repository isn't read all the time", async () => {
    const { held, git, service } = following(2000);
    const { stop } = await service.watch("c", () => {});
    expect(held.waits[0]?.ms).toBe(git.runs * 2000 * REST);
    stop();
  });

  it("runs nothing once the watch ends, the project closes or Featra does", async () => {
    const { held, git, service, open } = following();
    const one = await service.watch("c", () => {});
    one.stop();
    expect(held.waits).toEqual([]);
    await service.watch("c", () => {});
    open.now = false;
    const before = git.runs;
    await held.tick();
    expect([git.runs, held.waits.length]).toEqual([before, 0]);
    open.now = true;
    await service.watch("c", () => {});
    const [due] = held.waits;
    const ran = git.runs;
    service.close();
    expect(held.waits).toEqual([]);
    // A wait that was over just then, and what the window had asked for just before.
    await due?.run();
    await service.watch("c", () => {});
    await expect(service.file("c", "a.txt")).rejects.toThrow(/aborted/);
    await service.idle();
    expect([git.runs, held.waits]).toEqual([ran, []]);
  });

  it("stops the first read when the pane closes during it", async () => {
    const held = heldTimers();
    const running = gate();
    const signals: (AbortSignal | undefined)[] = [];
    const hung = createFolderChanges({
      watches: notAStory,
      chats: { dirOf: () => repo.main, list: () => [{ id: "c" }] as unknown as ChatSummary[], info: () => null },
      timers: held.timers,
      isOpen: () => true,
      log: () => {},
      // A git that answers only once it is told to stop, as on a disk that hangs.
      gitRun: (_command, _dir, _args, options) => {
        signals.push(options?.signal);
        running.open();
        return new Promise((_, stop) => {
          options?.signal?.addEventListener("abort", () => stop(new Error("aborted")));
        });
      },
    });
    const kept: (() => void)[] = [];
    const first = hung.watch(
      "c",
      () => {},
      (stop) => void kept.push(stop),
    );
    await running.passed;
    expect(signals.map((s) => s?.aborted)).toEqual([false]);
    kept[0]?.();
    await first;
    await hung.idle();
    expect(signals.map((s) => s?.aborted)).toEqual([true]);
    expect(held.waits).toEqual([]);
  });

  it("keeps the list through one failed read, then says why, and comes back", async () => {
    const { held, git, service, logs } = following();
    const heard: FolderChanges[] = [];
    const { value, stop } = await service.watch("c", (c) => heard.push(c));
    git.fail = 1;
    await held.tick();
    expect(heard).toEqual([]);
    await held.tick();
    expect(heard).toEqual([{ state: "unreadable", reason: "busy" }]);
    await held.tick();
    expect(logs).toHaveLength(1);
    git.fail = 0;
    await held.tick();
    expect(heard.at(-1)).toEqual(value);
    stop();
  });

  it("says when the folder is gone", async () => {
    const { service } = following();
    await rm(repo.main, { recursive: true, force: true });
    const { value, stop } = await service.watch("c", () => {});
    expect(value).toMatchObject({ state: "unreadable" });
    expect(value).not.toMatchObject({ reason: FOLDER_CHANGES_MESSAGES.noRepo });
    stop();
  });
});
