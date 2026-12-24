/**
 * Project settings' Checks section (STORY-56): where checks run, the check command and the linked-test command, with
 * what Featra and the Dev Lead propose. The values live in the project's `.featra/config.yaml`, which git can change,
 * so the app's data folder also keeps the commands the user last confirmed: a different one in the file shows as
 * changed and does not run until the user confirms it. Proposals are kept there too and never apply by themselves.
 * The section also says whether GitHub is usable and holds the story PR settings (STORY-11) and the test report CI
 * uploads (STORY-57). GitHub detection starts with the load and has as long as one `gh` call to answer; past that the
 * section says GitHub couldn't be checked and shows the rest (BUG-29, ADR 0072).
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  CHECKS_COPY,
  DEFAULT_CONFIG,
  defaultChecksWhere,
  GITHUB_COPY,
  proposeCommands,
  type CheckField,
  type CheckProposal,
  type ChecksPatch,
  type ChecksView,
  type GithubDetection,
  type GithubUse,
  type ProjectConfig,
} from "@featra/work-format";
import { writeConfigValue } from "./config-writer.ts";
import { GH_TIMEOUT_MS } from "./gh-run.ts";
import { detectGithub, detectGithubUse, type GithubDeps } from "./github-detect.ts";
import { systemTimers, type Timers } from "./inbox.ts";
import { commandStore } from "./command-store.ts";
import type { Scan } from "./work-scan.ts";

export interface CheckSettingsDeps extends GithubDeps {
  scan: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The app's data folder, where the Dev Lead's proposals are kept; without it they last until exit. */
  dataDir?: string;
  /** The timer that ends the wait for GitHub detection; tests give a clock they move by hand. */
  timers?: Timers;
  /**
   * How long a load waits for GitHub detection: `ghTimeoutMs`, else `gh`'s own limit. 0, as tests give `gh` (BUG-28),
   * waits as long as detection takes.
   */
  detectTimeoutMs?: number;
}

const FILES_FOR_PROPOSALS = ["pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock", "package-lock.json"];
const DETECT_TTL_MS = 60_000;
/** The same for an answer GitHub didn't give: soon stale, so the next try, seconds later, asks again (BUG-92). */
const UNKNOWN_TTL_MS = 5_000;

/** What the project's files propose: the `test` script and a test runner it depends on. */
async function fromFiles(dir: string): Promise<CheckProposal[]> {
  const packageJson = await readFile(join(dir, "package.json"), "utf8").catch(() => null);
  const names = await readdir(dir).catch(() => [] as string[]);
  return proposeCommands({ packageJson, lockfiles: FILES_FOR_PROPOSALS.filter((f) => names.includes(f)) });
}

/** What GitHub detection found for the section; null when it didn't answer in time or failed. */
type Detected = { found: GithubDetection; use: GithubUse } | null;

const useKnown = (use: GithubUse) => !use.unknown;
/** Whether `found` answers where checks run by default: visibility counts only for a repo with workflows. */
const detectionKnown = (found: GithubDetection) =>
  !found.unknown && !(found.remote && found.workflows && found.public === null);

/**
 * `work`'s answer, or null once `ms` pass (then `late` runs) or when it fails; 0 waits as long as it takes (ADR 0072).
 */
export function bounded<T>(work: Promise<T>, ms: number, timers: Timers, late = () => {}): Promise<T | null> {
  const settled = work.catch(() => null);
  if (ms <= 0) return settled;
  return new Promise((resolve) => {
    const timer = timers.set(
      () => {
        late();
        resolve(null);
      },
      ms,
      "github-detect",
    );
    void settled.then((value) => {
      timers.clear(timer);
      resolve(value);
    });
  });
}

export function createCheckSettings(deps: CheckSettingsDeps) {
  const { scan, now, dataDir, timers = systemTimers() } = deps;
  const limit = deps.detectTimeoutMs ?? deps.ghTimeoutMs ?? GH_TIMEOUT_MS;
  const proposed = commandStore(dataDir, "check-proposals.json");
  const confirmed = commandStore(dataDir, "check-confirmed.json");
  const confirm = (dir: string, field: CheckField, value: string | null) => confirmed.set(dir, field, value);
  /** A detection per project, asked again after a minute, or within seconds when it failed or isn't `known`. */
  const cached = <T>(detect: (dir: string) => Promise<T>, known: (found: T) => boolean) => {
    const detected = new Map<string, { until: number; found: Promise<T> }>();
    return (dir: string): Promise<T> => {
      const hit = detected.get(dir);
      if (hit && now().getTime() < hit.until) return hit.found;
      const found = detect(dir);
      const kept = { until: now().getTime() + DETECT_TTL_MS, found };
      detected.set(dir, kept);
      const soon = () => void (kept.until = now().getTime() + UNKNOWN_TTL_MS);
      void found.then((answer) => (known(answer) ? undefined : soon()), soon);
      return found;
    };
  };
  /** What Featra found about GitHub in `dir`: remote, workflows, visibility. */
  const github = cached<GithubDetection>((dir) => detectGithub(dir, deps), detectionKnown);
  /** Whether GitHub is usable in `dir` for story PRs (STORY-11), and what is missing when it is not. */
  const githubUse = cached<GithubUse>((dir) => detectGithubUse(dir, deps), useKnown);
  /** Both detections for the section, cached as they are; null when either fails. */
  const both = cached<Detected>(
    (dir) =>
      Promise.all([github(dir), githubUse(dir)]).then(
        ([found, use]) => ({ found, use }),
        () => null,
      ),
    (answer) => answer !== null && detectionKnown(answer.found) && useKnown(answer.use),
  );
  /** Detections that passed the limit and haven't answered yet: no load or save waits on them again. */
  const late = new WeakSet<Promise<Detected>>();
  /**
   * Both detections, within `limit`. A late one goes on and is cached; until it answers, the section says GitHub
   * couldn't be checked at once, so a save after a hung detection doesn't wait the limit again.
   */
  const detect = (dir: string): Promise<Detected> => {
    const work = both(dir);
    if (late.has(work)) return Promise.resolve(null);
    return bounded(work, limit, timers, () => {
      late.add(work);
      void work.then(() => late.delete(work));
    });
  };

  /** The commands of the config that the user has confirmed (the only ones that run), and which are not confirmed. */
  async function changed(dir: string, config: ProjectConfig) {
    const known = await confirmed.get(dir);
    const current = { command: config.checkCommand, testCommand: config.linkedTestCommand };
    const fields = ["command", "testCommand"] as const;
    const ok = (f: CheckField) => (current[f] !== null && current[f] === known[f] ? current[f] : null);
    return {
      command: ok("command"),
      testCommand: ok("testCommand"),
      unconfirmed: fields.filter((f) => current[f] !== null && current[f] !== known[f]),
    };
  }

  async function view(
    dir: string,
    config: ProjectConfig,
    error: string | null,
    detected: Detected,
  ): Promise<ChecksView> {
    // Unchecked, no default is shown: the checks themselves still wait on detection, which may yet say CI.
    const fallback = detected ? defaultChecksWhere(detected.found) : { where: null, reason: GITHUB_COPY.unchecked };
    const use = detected?.use ?? { usable: false, missing: GITHUB_COPY.unchecked };
    const theirs = await proposed.get(dir);
    const dev = (["command", "testCommand"] as const).flatMap((field): CheckProposal[] =>
      theirs[field] ? [{ field, value: theirs[field], source: "dev-lead" }] : [],
    );
    const current = { command: config.checkCommand, testCommand: config.linkedTestCommand };
    const proposals = [...dev, ...(await fromFiles(dir))].filter((p) => p.value !== current[p.field]);
    return {
      where: config.checksWhere ?? fallback.where,
      chosen: config.checksWhere !== null,
      reason: config.checksWhere === null ? fallback.reason : "",
      command: config.checkCommand,
      testCommand: config.linkedTestCommand,
      proposals,
      unconfirmed: (await changed(dir, config)).unconfirmed,
      github: use,
      openStoryPrs: config.openStoryPrs,
      openFeaturePrs: config.openFeaturePrs,
      uat: config.uat,
      prRefreshMinutes: config.prRefreshMinutes,
      testReportArtifact: config.testReportArtifact,
      testReportFiles: config.testReportFiles,
      error,
    };
  }

  const load = async (dir: string, error: string | null = null): Promise<ChecksView> => {
    // Detection, and its time limit, start with the scan rather than after it.
    const detecting = detect(dir);
    const config = (await scan(dir).catch(() => null))?.collected.config;
    if (!config) {
      return { ...(await view(dir, DEFAULT_CONFIG, null, await detecting)), error: error ?? CHECKS_COPY.notFeatra };
    }
    return view(dir, config, error, await detecting);
  };

  return {
    github,
    githubUse,
    /** The commands the user has confirmed, which are the only ones that run, and which are not confirmed yet. */
    confirmed: changed,
    load: (dir: string) => load(dir),

    /** Writes the changed settings to the project's config; the first one the file refuses stops it and is reported. */
    async set(dir: string, patch: ChecksPatch): Promise<ChecksView> {
      const writes = [
        ["checksWhere", patch.where],
        ["checkCommand", patch.command],
        ["linkedTestCommand", patch.testCommand],
        ["openStoryPrs", patch.openStoryPrs],
        ["openFeaturePrs", patch.openFeaturePrs],
        ["uat", patch.uat],
        ["prRefreshMinutes", patch.prRefreshMinutes],
        ["testReportArtifact", patch.testReportArtifact],
        ["testReportFiles", patch.testReportFiles],
      ] as const;
      for (const [key, value] of writes) {
        if (value === undefined) continue;
        const { error } = await writeConfigValue<keyof ProjectConfig>(dir, key, value);
        if (error !== null) return load(dir, error);
      }
      // What the user saved or confirmed is what they now trust, and a saved command is no longer a proposal.
      const config = (await scan(dir))?.collected.config;
      const current = { command: config?.checkCommand ?? null, testCommand: config?.linkedTestCommand ?? null };
      for (const field of ["command", "testCommand"] as const) {
        if (patch[field] !== undefined) {
          await proposed.set(dir, field, null);
          await confirm(dir, field, patch[field]);
        } else if (patch.confirm?.includes(field) && config) await confirm(dir, field, current[field]);
      }
      return load(dir);
    },

    /** Puts the Dev Lead's proposal in the project's settings. It is only shown there, until the user confirms it. */
    async propose(dir: string, field: CheckField, value: string): Promise<void> {
      await proposed.set(dir, field, value);
      await scan(dir);
    },
  };
}

export type CheckSettings = ReturnType<typeof createCheckSettings>;
