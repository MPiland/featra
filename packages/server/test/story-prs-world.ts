/**
 * The world of the story PR tests (STORY-11): a real repository with FEAT-1's branch and STORY-1's worktree, the real
 * scanner, watches, card lane, settings and work-format rules. Only the platform is faked: GitHub is `fake-gh.cjs`
 * behind `ghCommand`, the remote is a bare repository on disk whose path names github.com (so it reads as a GitHub
 * remote and pushes stay on this computer), and the clock and timers are moved by hand.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { parseCard, setStatus, type Card } from "@featra/work-format";
import { createAllowedProjects, type AllowedProjects } from "../src/allowed-projects.ts";
import type { CardLane } from "../src/card-lane.ts";
import { createCheckSettings, type CheckSettings } from "../src/check-settings.ts";
import type { RemoteLimits } from "../src/git-remote.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createStoryEnding, type StoryEnding } from "../src/story-ending.ts";
import { createStoryPrs, type StoryPrs, type StoryPrsDeps } from "../src/story-prs.ts";
import { createScanner } from "../src/work-scan.ts";
import { createWorkWatches, type WatchFolder, type WorkWatches } from "../src/work-watch.ts";
import type { Recursive } from "../src/work-watch-targets.ts";
import { card, cardRepo, moved, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh, type FakeGhState } from "./fake-gh.ts";
import { manualClock } from "./manual-clock.ts";
import { detectingWith, newDetection, type Detection } from "./sign-in-trouble.ts";
import { bareRemote } from "./bare-remote.ts";

export const STORY_BRANCH = "featra/story-1-pr";
export const FEATURE_BRANCH = "feature/1-prs";

export interface PrStartOptions {
  /** More lines of the project's config. */
  yaml?: string;
  /** Whether the project has a GitHub remote; true by default. */
  remote?: boolean;
  /** The fake GitHub at the start. */
  gh?: Partial<FakeGhState>;
  /** A `gh` that isn't installed, in place of the fake. */
  noGh?: boolean;
  /** The story's status when the watch starts. */
  status?: string;
  /** The name of the GitHub remote; `origin` by default. */
  remoteName?: string;
  /** How long `gh` may take; none by default (`FAKE_GH_TIMEOUT_MS`). */
  ghTimeoutMs?: number;
  /** The time limits of what opening a PR sends; the server's own by default. */
  limits?: RemoteLimits;
}

export interface PrWorld {
  repo: CardRepo;
  tree: string;
  /** The bare repository that stands in for GitHub's copy. */
  remote: string;
  gh: FakeGh;
  clock: ReturnType<typeof manualClock>;
  prs: StoryPrs;
  /** Closes the PRs and watches them again, as a restart of Featra does: nothing in memory is left. */
  restart: () => Promise<void>;
  /** The stories being merged or abandoned, which the PRs share with Merge and Abandon, as in the server. */
  ending: StoryEnding;
  /** The lane the PRs write cards through, when a test sets one before `start`. */
  prLane?: CardLane;
  watches: WorkWatches;
  settings: CheckSettings;
  /** What the settings' detection of GitHub runs and logs (BUG-92). */
  detection: Detection;
  allowed: AllowedProjects;
  /** Whether Featra is closing, for every service that asks GitHub (BUG-137); not until a test says so. */
  closing: boolean;
  /** What the PRs logged. */
  logs: string[];
  start: (options?: PrStartOptions) => Promise<void>;
  /** The story's status changes in its worktree, as a session's report would write it, and everything settles. */
  move: (status: string, extra?: Partial<Card>) => Promise<void>;
  /** The story's status changes in its worktree, its history kept, as a session moving it would write it. */
  moveOn: (status: string) => Promise<void>;
  /** As `moveOn`, but a scan first catches the card mid-write: emptied, its new text not written yet (BUG-23). */
  moveCaughtMidWrite: (status: string) => Promise<void>;
  read: () => Promise<Card>;
  /** The branches the remote has. */
  remoteBranches: () => string[];
  /** Waits for every open and read in flight. */
  settle: () => Promise<void>;
  /** The `gh` calls of one kind (`pr view`, `pr list`, `api`). */
  callsOf: (kind: string) => Promise<string[][]>;
  /** What the poller calls when it reads a story's PR merged on GitHub (STORY-12); nothing until a test sets it. */
  onMerged?: StoryPrsDeps["onMerged"];
}

export const storyCard = (status: string, extra: Partial<Card> = {}): Card => ({
  ...moved(card("STORY-1", "story", "FEAT-1", "In Progress"), status),
  title: "Open a PR",
  description: "As a user, I want a PR.",
  acs: [{ text: "It opens", done: false, test: null }],
  branch: STORY_BRANCH,
  ...extra,
});

/** With `watchFolder`, the watches' file watcher instead of this system's own, and how it watches (`recursive`). */
export function prWorld({
  watchFolder,
  recursive,
}: { watchFolder?: WatchFolder; recursive?: Recursive } = {}): PrWorld {
  let scanner: ReturnType<typeof createScanner>;
  const w = {} as PrWorld;

  w.read = async () => parseCard(await w.repo.read(w.tree, "STORY-1"));
  w.remoteBranches = () => w.repo.git(w.remote, "branch", "--format=%(refname:short)").split("\n").filter(Boolean);
  w.settle = async () => {
    await w.watches.scan(w.repo.main);
    await w.prs.idle();
  };
  w.move = async (status, extra = {}) => {
    await w.repo.write(w.tree, storyCard(status, extra));
    await w.settle();
    // The PR's own write is heard by the watch too.
    await w.settle();
  };
  w.moveOn = async (status) => {
    await w.repo.write(w.tree, setStatus(await w.read(), status, "session:test", w.clock.now().toISOString()));
    await w.settle();
    await w.settle();
  };
  w.moveCaughtMidWrite = async (status) => {
    const next = setStatus(await w.read(), status, "session:test", w.clock.now().toISOString());
    // A write empties the file before it writes the text; a scan in between reads an empty card.
    await writeFile(w.repo.file(w.tree, "STORY-1"), "");
    await w.settle();
    await w.repo.write(w.tree, next);
    await w.settle();
    await w.settle();
  };
  w.callsOf = async (kind) =>
    (await w.gh.calls()).map((c) => c.args).filter((a) => a.slice(0, kind.split(" ").length).join(" ") === kind);

  w.start = async ({
    yaml = "",
    remote = true,
    gh = {},
    noGh = false,
    status = "In Progress",
    remoteName = "origin",
    ghTimeoutMs = FAKE_GH_TIMEOUT_MS,
    limits,
  }: PrStartOptions = {}) => {
    const { repo } = w;
    await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\n${yaml}`);
    repo.commit(repo.main, "config");
    w.remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
    if (remote) repo.git(repo.main, "remote", "add", remoteName, w.remote);
    repo.git(repo.main, "branch", FEATURE_BRANCH);
    w.tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
    await repo.write(w.tree, storyCard(status));
    w.gh = await fakeGh({ remote: w.remote, ...gh });
    const deps = { ghCommand: noGh ? "gh-that-is-not-installed" : w.gh.command, ghTimeoutMs };
    if (noGh) w.detection.ghCommand = deps.ghCommand;
    w.detection.ghTimeoutMs = ghTimeoutMs;
    w.settings = createCheckSettings(
      detectingWith(w.detection, w.gh.command, { scan: w.watches.scan, now: w.clock.now }),
    );
    w.allowed.set([repo.main]);
    w.ending = createStoryEnding();
    const watchPrs = () =>
      createStoryPrs({
        scan: w.watches.scan,
        observe: w.watches.observe,
        allowed: w.allowed,
        settings: w.settings,
        now: w.clock.now,
        timers: w.clock.timers,
        log: (message) => void w.logs.push(message),
        ending: w.ending,
        limits,
        lane: w.prLane,
        onMerged: async (...merged) => w.onMerged?.(...merged),
        ...deps,
        ended: () => w.closing,
      });
    w.prs = watchPrs();
    w.restart = async () => {
      w.prs.close();
      w.prs = watchPrs();
      await w.settle();
      await w.settle();
    };
    await w.watches.watch(repo.main, () => {});
    // The project's watch starts, which reads its PRs once.
    await w.settle();
  };

  beforeEach(async () => {
    w.repo = await cardRepo();
    w.repo.git(w.repo.main, "config", "user.name", "Test");
    w.repo.git(w.repo.main, "config", "user.email", "test@example.invalid");
    await w.repo.write(w.repo.main, card("FEAT-1", "feature", null, "active"));
    await w.repo.write(w.repo.main, storyCard("Ready"));
    w.repo.commit(w.repo.main, "plan");
    w.logs = [];
    w.closing = false;
    w.allowed = createAllowedProjects();
    w.detection = newDetection();
    w.clock = manualClock(Date.parse("2026-11-12T10:00:00Z"));
    scanner = createScanner(createRepoGit());
    w.watches = createWorkWatches(scanner, () => {}, watchFolder, recursive);
  });
  afterEach(async () => {
    w.prs?.close();
    w.watches.close();
    await scanner.close();
    await w.gh?.dispose();
    await w.repo.dispose();
  });
  return w;
}
