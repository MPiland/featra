/**
 * STORY-26: what the pane says of a folder on a bare commit between two scans of the project, and what finding that out
 * costs. The real service on a real repository and its scan; the test only keeps back later scans, and a git.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FOLDER_CHANGES_MESSAGES, type ChatSummary, type FolderChanges } from "@featra/work-format";
import { createFolderChanges } from "../src/folder-changes.ts";
import { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scan } from "../src/work-scan.ts";
import { card, type CardRepo } from "./card-repo.ts";
import { changesRepo, FEATURE, rows, STORY } from "./changes-repo.ts";
import { gate } from "./gate.ts";
import { heldTimers } from "./held-timers.ts";

const scanner = createScanner(createRepoGit());
let repo: CardRepo;
/** The story's folder, where its chat works. */
let tree: string;
let scan: Scan | null;

const commit = async (path: string) => {
  await writeFile(join(tree, path), "x\n");
  repo.commit(tree, path);
};
const rescan = async () => void (scan = await scanner.scan(repo.main));

beforeEach(async () => {
  ({ repo, tree } = await changesRepo());
  await repo.write(repo.main, card("FEAT-1", "feature", null, "In Progress"));
  await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "In Progress", { branch: STORY }));
  repo.commit(repo.main, "plan");
  await commit("mine.txt");
});
afterEach(async () => {
  await scanner.close();
  await repo.dispose();
});

/** The service with the story's chat; no scan follows the one in `scan`. `slow` stands in for the search of the branches. */
function panes(slow?: (signal: AbortSignal | undefined) => Promise<never> | undefined) {
  const asked = { times: 0 };
  const service = createFolderChanges({
    watches: {
      observe: (_dir, pick) => Promise.resolve({ value: pick(scan, { state: "none" } as never), stop: () => {} }),
      shown: () => Promise.resolve(scan),
      fresh: () => Promise.resolve(),
    },
    chats: {
      dirOf: () => repo.main,
      list: () => [{ id: "c", story: { id: "STORY-1" } }] as unknown as ChatSummary[],
      info: () => ({ cwd: tree }) as never,
    },
    timers: heldTimers().timers,
    isOpen: () => true,
    log: () => {},
    gitRun: (command, dir, args, options) => {
      if (!args.some((a) => a.startsWith("--contains"))) return runGit(command, dir, args, options);
      asked.times += 1;
      return slow?.(options?.signal) ?? runGit(command, dir, args, options);
    },
  });
  const open = async (): Promise<FolderChanges> => {
    const { value, stop } = await service.watch("c", () => {});
    stop();
    return value;
  };
  return { asked, service, open };
}

it("goes on with the story when its rebase ended after the scan, also when no scan follows", async () => {
  await repo.commitOn(FEATURE, (t) => writeFile(join(t, "theirs.txt"), "x\n"), "theirs");
  expect(() => repo.git(tree, "rebase", "-q", "-x", "git rev-parse --verify -q refs/go", FEATURE)).toThrow(/rebase/i);
  await rescan();
  repo.git(tree, "update-ref", "refs/go", "HEAD");
  repo.git(tree, "rebase", "--continue");
  const { open, service } = panes();
  expect(rows(await open())).toEqual(["added mine.txt +1 -0"]);
  expect(await service.file("c", "mine.txt")).toMatchObject({ state: "lines" });
});

it("says so when the folder went to other work after the scan", async () => {
  repo.git(tree, "checkout", "-q", "--detach");
  await rescan();
  repo.git(tree, "checkout", "-q", "--detach", "main");
  expect(rows(await panes().open())).toEqual([FOLDER_CHANGES_MESSAGES.offBranch]);
});

/** Puts the folder on a commit after the story's branch, which only a search of every branch tells is the story's. */
async function goOn() {
  repo.git(tree, "checkout", "-q", "--detach");
  await commit("on.txt");
  await rescan();
}

it("searches the branches once for a commit, and again when one of them moved, also on GitHub", async () => {
  await goOn();
  const { asked, open, service } = panes();
  expect(rows(await open())).toContain("added on.txt +1 -0");
  expect(await service.file("c", "on.txt")).toMatchObject({ state: "lines" });
  expect(await service.file("c", "mine.txt")).toMatchObject({ state: "lines" });
  expect(asked.times).toBe(1);
  repo.git(tree, "update-ref", "refs/remotes/origin/other", "HEAD");
  expect(rows(await open())).toEqual([FOLDER_CHANGES_MESSAGES.offBranch]);
  await expect(service.file("c", "on.txt")).rejects.toThrow(FOLDER_CHANGES_MESSAGES.offBranch);
  expect(asked.times).toBe(2);
});

it("stops the search when the pane closes, and keeps no answer of one that was stopped or failed", async () => {
  await goOn();
  const running = gate();
  const signals: (AbortSignal | undefined)[] = [];
  const answers = [
    // Answers only once it is told to stop, as with very many branches.
    (signal: AbortSignal | undefined) => {
      signals.push(signal);
      running.open();
      return new Promise<never>((_, stop) => {
        signal?.addEventListener("abort", () => stop(new Error("aborted")));
      });
    },
    () => Promise.reject(new Error("busy")),
  ];
  const { asked, open, service } = panes((signal) => answers.shift()?.(signal));
  const kept: (() => void)[] = [];
  const first = service.watch(
    "c",
    () => {},
    (stop) => void kept.push(stop),
  );
  await running.passed;
  kept[0]?.();
  expect(signals.map((s) => s?.aborted)).toEqual([true]);
  expect((await first).value).toEqual({ state: "waiting" });
  await expect(open()).rejects.toThrow("busy");
  expect(rows(await open())).toContain("added on.txt +1 -0");
  expect(asked.times).toBe(3);
});
