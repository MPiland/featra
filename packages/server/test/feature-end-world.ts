/**
 * The world of the feature end tests (STORY-14): a real repository with FEAT-1 in progress on its branch and its
 * stories finished, the real scanner, watches, card lane, settings, feature end, checks, PRs and merge, and the
 * work-format rules. Only the platform is faked: GitHub (`fake-gh.cjs` over a bare remote whose path names
 * github.com), the clock and timers, the check command (a small Node script of the project that reads its verdict
 * from a file), and the chat manager, which records the notices it is asked to post. `beforeLane` stands in for
 * something else on the computer acting at a given moment: it runs once, as the next job enters the real card lane.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { parseCard, serializeCard, toIso, withFeatureAccepted, type Card, type Notice } from "@featra/work-format";
import { createAllowedProjects, type AllowedProjects } from "../src/allowed-projects.ts";
import { createCardLane } from "../src/card-lane.ts";
import type { ChatManager } from "../src/chat-manager-types.ts";
import { createCheckSettings, type CheckSettings } from "../src/check-settings.ts";
import { createFeatureEnd, type FeatureEnd } from "../src/feature-end.ts";
import { createFeatureReverts, type FeatureReverts } from "../src/feature-reverted.ts";
import { createMergeGit } from "../src/merge-git.ts";
import type { Timers } from "../src/inbox.ts";
import { createOutsideMerges, type OutsideMerges } from "../src/outside-merges.ts";
import { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { createWorkWatches, type WatchFolder, type WorkWatches } from "../src/work-watch.ts";
import { card, cardPath, cardRepo, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh, type FakeGhState } from "./fake-gh.ts";
import { manualClock, MINUTE } from "./manual-clock.ts";
import { detectingWith, newDetection, type Detection } from "./sign-in-trouble.ts";
import { TEST_PROCESS_LIMIT_MS } from "./until.ts";
import { bareRemote } from "./bare-remote.ts";

export const FEATURE_BRANCH = "feature/1-ship";
export const LEAD = "lead-1";
export const PR = "https://github.com/acme/app/pull/1";

/** The check command; while `hold` exists, each run waits before it reads its verdict. */
const check = (hold: string) => `const fs = require("fs");
while (fs.existsSync(${JSON.stringify(hold)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
const verdict = fs.readFileSync("verdict.txt", "utf8").trim();
if (verdict === "hang") setInterval(() => {}, 1000);
else if (verdict !== "pass") { console.log("boom: " + verdict); process.exit(1); }
`;

export interface FeatureStartOptions {
  /** More lines of the project's config. */
  yaml?: string;
  /** Whether the project has a GitHub remote; true by default. */
  remote?: boolean;
  /** The fake GitHub at the start. */
  gh?: Partial<FakeGhState>;
  /** Where checks run; `local` runs `node check.cjs` here, else CI on the PR. */
  checks?: "local" | "ci";
  /** STORY-2's status: Cancelled by default, which Accept counts as finished. */
  story2?: string;
  /** How long a check run may take; `TEST_PROCESS_LIMIT_MS` by default. */
  checkTimeoutMs?: number;
  /** The clock of the check run limit; the system's by default. */
  checkTimers?: Timers;
  /** Whether a story session under FEAT-1 names its Dev Lead; true by default. */
  lead?: boolean;
  /** What was done before Featra started, over the project and its fake GitHub. */
  before?: () => Promise<void>;
}

export interface FeatureWorld {
  repo: CardRepo;
  remote: string;
  gh: FakeGh;
  clock: ReturnType<typeof manualClock>;
  watches: WorkWatches;
  settings: CheckSettings;
  /** What the settings' detection of GitHub runs and logs (BUG-92). */
  detection: Detection;
  allowed: AllowedProjects;
  features: FeatureEnd;
  /** What the Inbox says of a merge on GitHub (BUG-113). */
  outside: OutsideMerges;
  notices: { chat: string; notice: Notice }[];
  /** What the feature end logged. */
  logs: string[];
  /** How many of the next notices fail to post. */
  notifyFails: number;
  /** Runs once, as the next job enters the card lane. */
  beforeLane: (() => Promise<void>) | null;
  /** Hears each git of the merges, before it runs. */
  onGit: ((args: readonly string[]) => Promise<void>) | null;
  start: (options?: FeatureStartOptions) => Promise<void>;
  /** Waits for the scan, the reads and the check runs in flight. */
  settle: () => Promise<void>;
  /** Moves the clock past a read and lets what it started finish. */
  poll: () => Promise<void>;
  /** FEAT-1 as its branch has it. */
  onFeature: () => Card;
  /** FEAT-1 as main has it. */
  onMain: () => Card;
  /** A commit of `file` on `branch`, which isn't checked out. */
  commitOn: (branch: string, file: string, text: string) => Promise<void>;
  /**
   * The user's Accept committed onto the feature branch, as a failed Approve leaves it (STORY-70): Merge to main is then
   * the retry. Written with work-format's own rules.
   */
  acceptOnBranch: () => Promise<void>;
  /**
   * Featra quits and starts again: a new feature end over the same project, its memory gone. Its `gh` then has
   * `ghTimeoutMs` to answer, no limit by default (BUG-28).
   */
  restart: (ghTimeoutMs?: number) => Promise<void>;
  /** The feature's PR, or its later one at `pr`, merged on GitHub by someone else at the branch's tip; the merge. */
  mergedOnGithub: (pr?: number) => Promise<string>;
  /** The check runs from now wait, after they start, until `releaseChecks`. */
  holdChecks: () => Promise<void>;
  releaseChecks: () => Promise<void>;
  tip: (branch: string) => string;
  parents: (cwd: string, rev: string) => string[];
  remoteGit: (...args: string[]) => string;
  callsOf: (kind: string) => Promise<string[][]>;
}

/** With `watchFolder`, the watches' file watcher: one that never fires stands in for a system that reports late. */
export function featureWorld({ watchFolder }: { watchFolder?: WatchFolder } = {}): FeatureWorld {
  let scanner: ReturnType<typeof createScanner>;
  let reverts: FeatureReverts;
  let lead = true;
  const w = {} as FeatureWorld;
  /** Outside the repository, so no scan or commit sees it. */
  const holdFile = () => join(w.repo.root, "checks.hold");
  const chats = {
    list: () =>
      (lead ? [{ id: "chat-1", story: { id: "STORY-1", parent: LEAD } }] : []) as unknown as ReturnType<
        ChatManager["list"]
      >,
    notify: (chat: string, notice: Notice) => {
      if (w.notifyFails > 0) {
        w.notifyFails--;
        throw new Error("The chat is busy.");
      }
      w.notices.push({ chat, notice });
    },
  };
  const realLane = createCardLane();
  const lane = {
    exclusive: <T>(job: () => Promise<T>) =>
      realLane.exclusive(async () => {
        const before = w.beforeLane;
        w.beforeLane = null;
        await before?.();
        return job();
      }),
  };

  let checkTimeoutMs = TEST_PROCESS_LIMIT_MS;
  let checkTimers: Timers | undefined;
  const log = (message: string) => void w.logs.push(message);
  const gitRun: typeof runGit = async (command, dir, args, options) => {
    await w.onGit?.(args);
    return runGit(command, dir, args, options);
  };
  const build = (ghTimeoutMs = FAKE_GH_TIMEOUT_MS) => {
    const { observe } = w.watches;
    w.outside = createOutsideMerges({ observe, allowed: w.allowed, now: w.clock.now, log });
    return createFeatureEnd({
      scan: w.watches.scan,
      read: w.watches.read,
      gitRun,
      observe: w.watches.observe,
      allowed: w.allowed,
      settings: w.settings,
      chats,
      now: w.clock.now,
      timers: w.clock.timers,
      lane,
      log,
      outside: w.outside,
      reverts,
      ghCommand: w.gh.command,
      ghTimeoutMs,
      checkTimeoutMs,
      ...(checkTimers ? { checkTimers } : {}),
    });
  };

  w.settle = async () => {
    await w.watches.scan(w.repo.main);
    await w.features.idle();
    await w.watches.scan(w.repo.main);
    await w.features.idle();
    await w.outside.idle();
  };
  w.poll = async () => {
    // A look still running has set no timer yet, so the clock would pass it by (BUG-160).
    await w.features.idle();
    w.clock.advance(3 * MINUTE);
    await w.settle();
  };
  w.onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "FEAT-1"));
  w.onMain = () => parseCard(w.repo.show(w.repo.main, "main", "FEAT-1"));
  w.commitOn = (branch, file, text) =>
    w.repo.commitOn(branch, (tree) => writeFile(join(tree, file), text), `${branch}: ${file}`);
  w.mergedOnGithub = async (pr = 0) => {
    const base = w.remoteGit("rev-parse", "main");
    const head = w.remoteGit("rev-parse", FEATURE_BRANCH);
    const tree = w.remoteGit("merge-tree", "--write-tree", base, head).split("\n")[0]!;
    const merge = w.remoteGit("commit-tree", tree, "-p", base, "-p", head, "-m", "Merge pull request #1");
    w.remoteGit("update-ref", "refs/heads/main", merge, base);
    await w.gh.change((s) => void Object.assign(s.prs[pr]!, { state: "MERGED", headSha: head, mergeSha: merge }));
    return merge;
  };
  w.acceptOnBranch = () => {
    const accepted = withFeatureAccepted(w.onFeature(), "user", toIso(w.clock.now()));
    return w.commitOn(FEATURE_BRANCH, cardPath("FEAT-1"), serializeCard(accepted));
  };
  w.holdChecks = () => writeFile(holdFile(), "");
  w.releaseChecks = () => rm(holdFile(), { force: true });
  w.tip = (branch) => w.repo.git(w.repo.main, "rev-parse", `refs/heads/${branch}`).trim();
  w.parents = (cwd, rev) => w.repo.git(cwd, "log", "-1", "--format=%P", rev).trim().split(" ").filter(Boolean);
  w.remoteGit = (...args) => w.repo.git(w.remote, ...args).trim();
  w.callsOf = async (kind) =>
    (await w.gh.calls()).map((c) => c.args).filter((a) => a.slice(0, kind.split(" ").length).join(" ") === kind);

  w.start = async (options: FeatureStartOptions = {}) => {
    const { yaml = "", remote = true, gh = {}, checks = "local", story2 } = options;
    const { repo } = w;
    lead = options.lead ?? true;
    const where = checks === "local" ? "checksWhere: local\ncheckCommand: node check.cjs\n" : "checksWhere: ci\n";
    await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\n${where}${yaml}`);
    await writeFile(join(repo.main, "check.cjs"), check(holdFile()));
    await writeFile(join(repo.main, "verdict.txt"), "pass\n");
    if (story2) await repo.write(repo.main, card("STORY-2", "story", "FEAT-1", story2));
    repo.commit(repo.main, "project");
    w.remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
    if (remote) {
      repo.git(repo.main, "remote", "add", "origin", w.remote);
      repo.git(repo.main, "push", "-q", "origin", "main");
    }
    repo.git(repo.main, "branch", FEATURE_BRANCH);
    // The feature has work of its own, so its branch is active (one with no commits reads as merged).
    await w.commitOn(FEATURE_BRANCH, "feature.txt", "feature\n");
    w.gh = await fakeGh({ remote: w.remote, ...gh });
    await options.before?.();
    w.settings = createCheckSettings(
      detectingWith(w.detection, w.gh.command, { scan: w.watches.scan, now: w.clock.now }),
    );
    await w.settings.set(repo.main, { confirm: ["command"] });
    w.allowed.set([repo.main]);
    checkTimeoutMs = options.checkTimeoutMs ?? TEST_PROCESS_LIMIT_MS;
    checkTimers = options.checkTimers;
    w.features = build();
    await w.watches.watch(repo.main, () => {});
    await w.settle();
  };
  w.restart = async (ghTimeoutMs) => {
    w.features.close();
    await w.features.idle();
    w.outside.close();
    await w.outside.idle();
    reverts = createFeatureReverts(createMergeGit("git", gitRun), log);
    w.features = build(ghTimeoutMs);
    await w.settle();
  };

  beforeEach(async () => {
    w.notices = [];
    w.logs = [];
    w.detection = newDetection();
    w.notifyFails = 0;
    w.beforeLane = null;
    w.onGit = null;
    w.repo = await cardRepo();
    w.repo.git(w.repo.main, "config", "user.name", "Test");
    w.repo.git(w.repo.main, "config", "user.email", "test@example.invalid");
    await w.repo.write(w.repo.main, card("FEAT-1", "feature", null, "active", { title: "Ship it" }));
    await w.repo.write(w.repo.main, card("STORY-1", "story", "FEAT-1", "Done"));
    w.repo.commit(w.repo.main, "plan");
    w.allowed = createAllowedProjects();
    w.clock = manualClock(Date.parse("2026-11-12T10:00:00Z"));
    reverts = createFeatureReverts(createMergeGit("git", gitRun), log);
    // The scan and the feature end ask the same judge, also after a restart.
    scanner = createScanner(createRepoGit(), { log, reverts: { here: (at, main) => reverts.here(at, main) } });
    w.watches = createWorkWatches(scanner, () => {}, watchFolder);
  });
  afterEach(async () => {
    w.features?.close();
    w.outside?.close();
    await w.outside?.idle();
    w.watches.close();
    await scanner.close();
    await w.gh?.dispose();
    await w.repo.dispose();
  });
  return w;
}
