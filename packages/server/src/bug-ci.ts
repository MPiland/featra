/**
 * A bug's CI (STORY-100, ADR 0068): what GitHub reports for its own commit, read through `gh` (no token of Featra's).
 * Every check run and commit status on that commit counts, every page of them, as a bug has no PR whose base names
 * required ones; the feature PR's checks are among them when its head is that commit. With the project's test report
 * named, a passing commit's report proves the bug's criteria too, as a story's PR's does (STORY-57), each proof linking
 * to the commit's checks on GitHub. CI is read only once a PR includes the commit: until then nothing runs CI for it.
 */
import {
  BUG_CHECKS_COPY,
  ciProof,
  commitChecks,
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
import { ghJson } from "./gh-run.ts";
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

/**
 * The list at `key` of GitHub's answers for `path`, page after page until its `total_count` is read, as one answer;
 * null when a page can't be read. Past `MAX_PAGES` it says fewer than its count, which reads as unread.
 */
async function allPages(dir: string, path: string, key: string, deps: CiReportDeps) {
  const all: unknown[] = [];
  let total: unknown;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const raw = await ghJson(dir, ["api", `${path}?per_page=${PAGE}&page=${page}`], ghOptions(deps));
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

/** Whether a PR in `repo` includes commit `sha`, so CI runs on it; null when GitHub can't be read. */
export async function prIncludes(dir: string, repo: string, sha: string, deps: CiReportDeps): Promise<boolean | null> {
  if (!safe(repo, sha)) return null;
  const answer = await ghJson(dir, ["api", `repos/${repo}/commits/${sha}/pulls`], ghOptions(deps));
  return Array.isArray(answer) ? answer.length > 0 : null;
}

/**
 * Reads bug `card`'s CI for `sha`, its own commit: a verdict to record when every check has finished, with the
 * criteria CI's report proves; else only what the card shows (running, nothing reported yet, or unread).
 */
export async function readBugCi(
  dir: string,
  card: Card,
  config: ProjectConfig,
  repo: string,
  sha: string,
  at: Date,
  deps: CiReportDeps = {},
): Promise<BugCiRead> {
  const read = await checksOn(dir, repo, sha, deps);
  const none = { outcome: null, reported: false };
  if (read === null) return { ...none, checks: shown({ note: BUG_CHECKS_COPY.unread }) };
  if (read.verdict === "none") return { ...none, checks: shown({ idle: BUG_CHECKS_COPY.waiting(sha) }) };
  if (read.verdict === "pending") return { ...none, checks: shown({ running: true }) };
  const passed = read.verdict === "passing";
  const last = { passed, command: BUG_CHECKS_COPY.ci, at: toIso(at), output: BUG_CHECKS_COPY.failing(read.failing) };
  const artifact = config.testReportArtifact;
  if (!passed || !artifact) return { outcome: { passed, acs: [], head: sha }, checks: shown({ last }), reported: true };
  const found = await readCiRunReports(dir, sha, { artifact, files: config.testReportFiles }, deps);
  // Verified now; the report's proof once it can be read, on a later read of the same commit.
  if (!found || found.kind === "running") {
    const checks = shown({ last, note: BUG_CHECKS_COPY.reportPending });
    return { outcome: { passed, acs: [], head: sha }, checks, reported: false };
  }
  const { acs, proof } = ciProof(
    card,
    found.reports.flatMap((r) => r.cases),
    found.note,
  );
  // A bug has no PR to link a run's page from: each proof links to the commit's checks.
  const run = commitChecksUrl(repo, sha) ?? undefined;
  return {
    outcome: { passed, acs: acs.map((a) => (a.passed && run ? { ac: a.ac, passed: a.passed, run } : a)), head: sha },
    checks: shown({ last, failedAcs: proof.failedAcs, note: proof.note }),
    reported: true,
  };
}
