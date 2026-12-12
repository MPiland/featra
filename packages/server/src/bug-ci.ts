/**
 * A bug's CI (STORY-100, ADR 0068): what GitHub reports for its own commit, read through `gh` (no token of Featra's).
 * Every check run and commit status on that commit counts, as a bug has no PR whose base names required ones; the
 * feature PR's checks are among them when its head is that commit. With the project's test report named, a passing
 * commit's report proves the bug's criteria too, as a story's PR's does (STORY-57).
 */
import {
  BUG_CHECKS_COPY,
  ciProof,
  commitChecks,
  toIso,
  type Card,
  type CardChecks,
  type CheckOutcome,
  type ProjectConfig,
} from "@featra/work-format";
import { readCiRunReports, type CiReportDeps } from "./ci-report.ts";
import { ghJson } from "./gh-run.ts";
import { ghOptions } from "./github-prs.ts";

const SHA = /^[0-9a-f]{40,64}$/i;
const REPO = /^[\w.-]+\/[\w.-]+$/;

/** What a read of a bug's CI says: evidence to record, and what its card shows. */
export interface BugCiRead {
  outcome: CheckOutcome | null;
  checks: CardChecks;
}

const shown = (over: Partial<CardChecks>): CardChecks => ({
  running: false,
  idle: null,
  last: null,
  failedAcs: [],
  note: null,
  ...over,
});

/** Every check GitHub reports for `sha` in `repo` (`owner/name`); null when it can't be read. */
async function checksOn(dir: string, repo: string, sha: string, deps: CiReportDeps) {
  if (!SHA.test(sha) || !REPO.test(repo)) return null;
  const at = `repos/${repo}/commits/${sha}`;
  const [runs, statuses] = await Promise.all([
    ghJson(dir, ["api", `${at}/check-runs?per_page=100`], ghOptions(deps)),
    ghJson(dir, ["api", `${at}/status?per_page=100`], ghOptions(deps)),
  ]);
  return commitChecks(runs, statuses);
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
  if (read === null) return { outcome: null, checks: shown({ note: BUG_CHECKS_COPY.unread }) };
  if (read.verdict === "none") return { outcome: null, checks: shown({ idle: BUG_CHECKS_COPY.waiting(sha) }) };
  if (read.verdict === "pending") return { outcome: null, checks: shown({ running: true }) };
  const passed = read.verdict === "passing";
  const last = { passed, command: BUG_CHECKS_COPY.ci, at: toIso(at), output: BUG_CHECKS_COPY.failing(read.failing) };
  const artifact = config.testReportArtifact;
  const found =
    passed && artifact ? await readCiRunReports(dir, sha, { artifact, files: config.testReportFiles }, deps) : null;
  if (!found || found.kind === "running") return { outcome: { passed, acs: [], head: sha }, checks: shown({ last }) };
  // A bug has no PR to link a run's page from: its proof keeps the commit, not the run.
  const { acs, proof } = ciProof(
    card,
    found.reports.flatMap((r) => r.cases),
    found.note,
  );
  return {
    outcome: { passed, acs, head: sha },
    checks: shown({ last, failedAcs: proof.failedAcs, note: proof.note }),
  };
}
