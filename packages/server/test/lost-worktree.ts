/**
 * The world of the tests on a worktree that goes, or loses its files, while Featra reads the project (BUG-157). FEAT-1 is
 * owned by its branch, checked out at `side`; main has the plan. The scanner and git are real. Only the file watchers are
 * fake: they report nothing, as when the system loses the event, and tell when one is started or ended, which is when
 * macOS drops what it hadn't reported yet.
 */
import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect } from "vitest";
import type { CardView, WorkList } from "@featra/work-format";
import { createScanner, type Scan, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches, type WatchFolder } from "../src/work-watch.ts";
import type { Recursive } from "../src/work-watch-targets.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";
import { countedGit } from "./counted-git.ts";
import { untimedLog } from "./untimed-log.ts";

export const BRANCH = "feature/1-ship";
export const ON_BRANCH = ["On its branch: STORY-1"];

/** Each feature of `list` with its stories. */
export const shown = (list: WorkList | undefined) =>
  list?.epics.flatMap((e) => e.features.map((f) => `${f.title}: ${f.stories.map((s) => s.id).join()}`));

/** What a card view has only when something can be done with the card. */
const OFFERS = [
  "startable",
  "mergeable",
  "abandonable",
  "awaiting",
  "sendBack",
  "preview",
  "browser",
] as const satisfies readonly (keyof CardView)[];
/** What `v` offers to do. */
export const offered = (v: CardView | null) => [
  ...OFFERS.filter((o) => v?.[o] !== undefined),
  ...(v?.prState?.create ? ["createPr"] : []),
  ...(v?.gaps.some((g) => g.action !== null) ? ["gap"] : []),
];

export const missingLine = (folder: string) =>
  `The worktree folder ${folder} is missing, though git lists it: its cards are shown from its last commit.`;

/** The start and the end of one look at the project. */
export interface LookTimes {
  from: number;
  to: number;
}

export function lostWorktree() {
  let calls: string[];
  let close: () => void;
  const w = {
    repo: {} as CardRepo,
    side: "",
    scanner: {} as Scanner,
    logged: [] as string[],
    heard: [] as WorkList[],
    looks: [] as LookTimes[],
    /** Each runs once, in turn, after a scan has read git and before it reads the worktrees' folders. */
    betweenReads: [] as (() => void)[],
    /** Each runs once, in turn, after a look and before the next can start. */
    afterLook: [] as (() => void | Promise<void>)[],
    /** Hears each watcher as it is started or ended. */
    watcherGoes: (() => {}) as (what: "start" | "end", path: string) => void,
    watchFolder: ((path: string) => {
      w.watcherGoes("start", path);
      return Object.assign(new EventEmitter(), { close: () => w.watcherGoes("end", path) }) as unknown as FSWatcher;
    }) as unknown as WatchFolder,
    gitReads: () => calls.filter((c) => c === "worktrees").length,
    removeSide: () => void w.repo.git(w.repo.main, "worktree", "remove", "--force", w.side),
    /** What `git worktree remove` has done when its files are gone and the worktree isn't forgotten yet. */
    loseFiles: () => rm(join(w.side, ".featra"), { recursive: true, force: true }),
    loseFolder: () => rm(w.side, { recursive: true, force: true }),
    /** A watch on the project that has settled: what it shows, and how often it reads git, is counted from here. */
    watching: async (recursive: Recursive, first: string[] = ON_BRANCH) => {
      const scan: Scanner["scan"] = async (...args) => {
        const from = performance.now();
        try {
          return await w.scanner.scan(...args);
        } finally {
          w.looks.push({ from, to: performance.now() });
          await w.afterLook.shift()?.();
        }
      };
      const watches = createWorkWatches({ ...w.scanner, scan }, untimedLog(w.logged), w.watchFolder, recursive);
      const { list, stop } = await watches.watch(w.repo.main, (l) => w.heard.push(l));
      close = () => {
        stop();
        watches.close();
      };
      expect(shown(list)).toEqual(first);
      await watches.scan(w.repo.main);
      await watches.scan(w.repo.main);
      calls.length = 0;
      w.looks.length = 0;
      return Object.assign(watches, {
        now: async () => shown((await watches.shown(w.repo.main))?.list),
        /** The project's last settled scan. */
        last: async () => (await watches.shown(w.repo.main)) as Scan,
        end: () => close(),
      });
    },
    /** The lists anyone heard that lack what the feature's branch has. */
    heardWithout: () => w.heard.map(shown).filter((l) => l?.join() !== ON_BRANCH.join()),
  };

  beforeEach(async () => {
    const repo = await cardRepo();
    w.repo = repo;
    await repo.write(repo.main, card("FEAT-1", "feature", null, "approved", { title: "On main" }));
    await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready"));
    repo.commit(repo.main, "plan");
    // Git's folder of worktrees stays once the feature's own is gone. Detached, so it owns and shows no card.
    repo.git(repo.main, "worktree", "add", "-q", "--detach", join(repo.root, "other"));
    w.side = repo.worktree(BRANCH, "side");
    await repo.write(w.side, card("FEAT-1", "feature", null, "active", { title: "On its branch" }));
    repo.commit(w.side, "start");
    w.betweenReads = [];
    w.afterLook = [];
    w.watcherGoes = () => {};
    w.logged = [];
    w.heard = [];
    w.looks = [];
    const counted = countedGit();
    calls = counted.calls;
    w.scanner = createScanner({
      ...counted.git,
      committedCards: async (...args) => {
        const cards = await counted.git.committedCards(...args);
        w.betweenReads.shift()?.();
        return cards;
      },
    });
    close = () => {};
  });

  afterEach(async () => {
    close();
    await w.scanner.close();
    await w.repo.dispose();
  });
  return w;
}
