/**
 * A bug's CI (STORY-100, ADR 0068): what GitHub reports for its own commit, read through `gh` (no token of Featra's).
 * Every check run and commit status on that commit counts, every page of them, as a bug has no PR whose base names
 * required ones; the feature PR's checks are among them when its head is that commit. With the project's test report
 * named, a passing commit's report proves the bug's criteria too, as a story's PR's does (STORY-57), each proof linking
 * to the commit's checks on GitHub. CI speaks for the commit only once a PR includes it and CI has reported on it, or on
 * a later commit with the same code; the bug's checks (bug-checks.ts) run on this computer whenever it can't. The PRs
 * that include it also give their heads (CI on a later commit only settles the local verdict) and whether they merged.
 */
import {
  BUG_CHECKS_COPY,
  ciProof,
  commitChecks,
  type CommitChecks,
  commitChecksUrl,
  isRecord,
  toIso,
  type Card,
  type CardChecks,
  type CheckOutcome,
  type ProjectConfig,
} from "@featra/work-format";
import { blankChecks } from "./check-requests.ts";
import { readCiRunReports, type CiReportDeps } from "./ci-report.ts";
import { runGh } from "./gh-run.ts";
import { ghOptions } from "./github-prs.ts";

const SHA = /^[0-9a-f]{40,64}$/i;
const REPO = /^[\w.-]+\/[\w.-]+$/;
/** GitHub's largest page, and how many pages are read before what is left counts as unread. */
const PAGE = 100;
const MAX_PAGES = 10;

/** What a read of a bug's CI says: evidence to record, what its card shows, and whether CI's report was read. */
export interface BugCiRead {
  outcome: CheckOutcome | null;
  checks: CardChecks;
  /** The report is read, or there is none to read; false while CI's report for a passing commit is still to come. */
  reported: boolean;
}

const shown = (over: Partial<CardChecks>): CardChecks => ({ ...blankChecks(), ...over });

/** Whether `sha` and `repo` are safe to put in a `gh api` path. */
const safe = (repo: string, sha: string) => SHA.test(sha) && REPO.test(repo);

/** What GitHub says of a commit it doesn't have (HTTP 422), as for one not pushed yet. */
const NO_COMMIT = /No commit found for SHA/;

/**
 * GitHub's answer to `gh api <path>`: its JSON; `unknown` when GitHub doesn't have the commit asked about; null when
 * `gh` couldn't be read (signed out, offline, timed out).
 */
async function api(dir: string, path: string, deps: CiReportDeps): Promise<{ value: unknown } | "unknown" | null> {
  const r = await runGh(dir, ["api", path], ghOptions(deps));
  if (!r) return null;
  if (r.code !== 0) return NO_COMMIT.test(`${r.stderr}\n${r.stdout}`) ? "unknown" : null;
  try {
    return { value: JSON.parse(r.stdout) as unknown };
  } catch {
    return null;
  }
}

/**
 * The list at `key` of GitHub's answers for `path`, page after page until its `total_count` is read, as one answer;
 * null when a page can't be read, or GitHub stops having the commit after its first page. Past `MAX_PAGES` it says
 * fewer than its count, which reads as unread.
 */
async function allPages(dir: string, path: string, key: string, deps: CiReportDeps) {
  const all: unknown[] = [];
  let total: unknown;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const answer = await api(dir, `${path}?per_page=${PAGE}&page=${page}`, deps);
    // A commit GitHub doesn't have has no checks; one it stopped having between pages can't be read.
    if (answer === "unknown") return page === 1 ? { total_count: 0, [key]: [] } : null;
    const raw = answer?.value;
    const list: unknown = isRecord(raw) ? raw[key] : undefined;
    if (!isRecord(raw) || !Array.isArray(list)) return null;
    all.push(...list);
    total = raw.total_count;
    if (list.length < PAGE || typeof total !== "number" || all.length >= total) break;
  }
  return { total_count: total, [key]: all };
}

/** Every check GitHub reports for `sha` in `repo` (`owner/name`); null when it can't be read. */
async function checksOn(dir: string, repo: string, sha: string, deps: CiReportDeps) {
  if (!safe(repo, sha)) return null;
  const at = `repos/${repo}/commits/${sha}`;
  const [runs, statuses] = await Promise.all([
    allPages(dir, `${at}/check-runs`, "check_runs", deps),
    allPages(dir, `${at}/status`, "statuses", deps),
  ]);
  return commitChecks(runs, statuses);
}

/**
 * A PR that includes a commit, as GitHub lists it: its head branch and commit, the branch it goes into (each null when
 * not said), whether it merged, and whether it is open.
 */
export interface PrWith {
  branch: string | null;
  head: string | null;
  base: string | null;
  merged: boolean;
  open: boolean;
}

const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

/**
 * The PRs in `repo` that include commit `sha`, so CI runs on it: `missing` for one GitHub doesn't have (not pushed
 * yet), which no PR includes; null when GitHub can't be read.
 */
export async function prsWith(
  dir: string,
  repo: string,
  sha: string,
  deps: CiReportDeps,
): Promise<PrWith[] | "missing" | null> {
  if (!safe(repo, sha)) return null;
  const answer = await api(dir, `repos/${repo}/commits/${sha}/pulls`, deps);
  if (answer === "unknown") return "missing";
  if (!Array.isArray(answer?.value)) return null;
  return answer.value.map((pr): PrWith => {
    const head: unknown = isRecord(pr) ? pr.head : undefined;
    const base: unknown = isRecord(pr) ? pr.base : undefined;
    return {
      branch: isRecord(head) ? text(head.ref) : null,
      head: isRecord(head) ? text(head.sha) : null,
      base: isRecord(base) ? text(base.ref) : null,
      merged: isRecord(pr) && text(pr.merged_at) !== null,
      open: isRecord(pr) && pr.state === "open",
    };
  });
}

/** The commit CI reported on, of a bug's own commit and those with its code, and what it reported. */
export interface Reporting {
  sha: string;
  checks: CommitChecks;
}

/**
 * The first of `shas` (the own commit, then later ones with its code, nearest first) that CI finished checking, with
 * what it reported; else the first it is still checking (running); `none` when CI reported on none of them; null when
 * GitHub can't be read.
 */
export async function reportingOf(
  dir: string,
  repo: string,
  shas: readonly string[],
  deps: CiReportDeps,
): Promise<Reporting | "none" | null> {
  let running: Reporting | null = null;
  for (const sha of shas) {
    const checks = await checksOn(dir, repo, sha, deps);
    if (checks === null) return null;
    if (checks.verdict === "passing" || checks.verdict === "failing") return { sha, checks };
    if (checks.verdict === "pending") running ??= { sha, checks };
  }
  return running ?? "none";
}

/**
 * Reads bug `card`'s CI for `own`, its own commit, from what CI reported on `reporting` (`own`, or a later commit with
 * its code): a verdict for `own` to record when every check has finished, with the criteria CI's report for that
 * commit proves; else only what the card shows (running).
 */
export async function readBugCi(
  dir: string,
  card: Card,
  config: ProjectConfig,
  repo: string,
  own: string,
  { sha, checks: read }: Reporting,
  at: Date,
  deps: CiReportDeps = {},
): Promise<BugCiRead> {
  // Still checking: shown running. Nothing reported (`reportingOf` gives no such commit): shown as nothing yet.
  if (read.verdict === "pending") return { outcome: null, reported: false, checks: shown({ running: true }) };
  if (read.verdict === "none") return { outcome: null, reported: false, checks: shown({}) };
  const passed = read.verdict === "passing";
  const last = { passed, command: BUG_CHECKS_COPY.ci, at: toIso(at), output: BUG_CHECKS_COPY.failing(read.failing) };
  const artifact = config.testReportArtifact;
  const verdict = { passed, acs: [], head: own, source: "ci" } as const;
  if (!passed || !artifact) return { outcome: verdict, checks: shown({ last }), reported: true };
  const found = await readCiRunReports(dir, sha, { artifact, files: config.testReportFiles }, deps);
  // Verified now; the report's proof once it can be read, on a later read of the same commit. A commit with no CI
  // runs has no report to wait for: that is read, and said (`noRuns`).
  if (!found || found.kind === "running") {
    const checks = shown({ last, note: found ? BUG_CHECKS_COPY.reportPending : BUG_CHECKS_COPY.reportUnread });
    return { outcome: verdict, checks, reported: false };
  }
  const { acs, proof } = ciProof(
    card,
    found.reports.flatMap((r) => r.cases),
    found.note,
  );
  // A bug has no PR to link a run's page from: each proof links to the commit's checks.
  const run = commitChecksUrl(repo, sha) ?? undefined;
  return {
    outcome: { ...verdict, acs: acs.map((a) => (a.passed && run ? { ac: a.ac, passed: a.passed, run } : a)) },
    checks: shown({ last, failedAcs: proof.failedAcs, note: proof.note }),
    reported: true,
  };
}
