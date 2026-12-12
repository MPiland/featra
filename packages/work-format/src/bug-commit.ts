/**
 * A bug's own commit (STORY-100, ADR 0068): what its checks run on and its Verified is for. A bug's fix lands on its
 * feature's branch (or the base branch), which other work and Featra's own card commits move too, so its own commit is
 * the newest one on that branch, following first parents, that changes more than cards. A commit of cards alone
 * (Featra recording a bug's evidence or Accept, filing a bug, another bug's evidence) never withdraws Verified. Pure:
 * the server reads the log, and GitHub's checks of the commit, and these rules decide.
 */
import { CARDS_DIR } from "./scaffold.ts";
import { checksVerdict, entryVerdict } from "./prs.ts";
import type { PrChecks } from "./prs-types.ts";
import { isRecord } from "./utils/guards.ts";

/**
 * The `git log` arguments, run at the repository's top, for the newest first-parent commit of `ref` that changes a file
 * outside the cards folder: git walks the history itself, however many commits of cards alone lie on top.
 */
export const codeCommitArgs = (ref: string): string[] => [
  "log",
  "--first-parent",
  "-n1",
  "--format=%H",
  ref,
  "--",
  ":/",
  `:(top,exclude)${CARDS_DIR}`,
];

/**
 * The `git log` arguments for the newest merge on `ref`'s first-parent history, newer than `after` when given: a merge
 * moves a bug's own commit whatever files it brings in.
 */
export const newestMergeArgs = (ref: string, after: string | null): string[] => [
  "log",
  "--first-parent",
  "--merges",
  "-n1",
  "--format=%H",
  after ? `${after}..${ref}` : ref,
];

/** The commit a `git log -n1 --format=%H` printed; null for none. */
export function loggedCommit(out: string): string | null {
  const commit = out.trim();
  return /^[0-9a-f]{7,64}$/i.test(commit) ? commit : null;
}

/** What GitHub reports for one commit, as one verdict, and the names of what failed. */
export interface CommitChecks {
  verdict: PrChecks;
  failing: string[];
}

/**
 * The entries of a GitHub list answer at `key` (`check_runs`, `statuses`); null when it isn't one, or when it holds
 * fewer than its `total_count`: a page left unread may hold a failure.
 */
function listOf(raw: unknown, key: string): unknown[] | null {
  const list = isRecord(raw) ? raw[key] : undefined;
  if (!isRecord(raw) || !Array.isArray(list)) return null;
  const total = raw.total_count;
  return typeof total === "number" && total > list.length ? null : list;
}

const nameOf = (entry: unknown): string => {
  if (!isRecord(entry)) return "";
  const name = typeof entry.name === "string" ? entry.name : entry.context;
  return typeof name === "string" ? name : "";
};

/**
 * Every check GitHub reports for a commit (the check runs and commit statuses REST answers) as one verdict: all must
 * pass, a failure wins over one still running, and none at all is `none`. Null when either answer can't be read, or
 * lists fewer than GitHub counts.
 */
export function commitChecks(runs: unknown, statuses: unknown): CommitChecks | null {
  const a = listOf(runs, "check_runs");
  const b = listOf(statuses, "statuses");
  if (a === null || b === null) return null;
  const all = [...a, ...b];
  const failing = all
    .filter((e) => entryVerdict(e) === "failed")
    .map(nameOf)
    .filter(Boolean);
  return { verdict: checksVerdict(all), failing: [...new Set(failing)] };
}

/** The message of Featra's commit recording a bug's check evidence on a branch no checkout has. */
export const checksRecordedMessage = (id: string) => `${id}: checks recorded`;

/** What a bug's card says of its checks when they run in CI (STORY-100). */
export const BUG_CHECKS_COPY = {
  ci: "CI",
  waiting: (commit: string) => `CI hasn't reported on ${commit.slice(0, 7)} yet.`,
  unread: "CI couldn't be read. Is gh signed in?",
  reportPending: "CI's test report isn't ready yet.",
  local: "Checks run on this computer until a PR includes this commit.",
  inCi: "Checks run in CI on this commit's PR.",
  failing: (names: readonly string[]) => (names.length > 0 ? `Failed: ${names.join(", ")}` : ""),
} as const;
