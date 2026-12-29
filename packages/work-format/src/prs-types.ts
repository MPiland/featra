/**
 * A story's PR as the card and the Work row show it (STORY-11): its state and its checks, as last read through the
 * user's `gh`, and whether GitHub is usable for the project at all. Types, copy and the checks for data that crosses
 * the socket only, so the client can import it without the card parser.
 */
import { isOneOf, isRecord } from "./utils/guards.ts";

export type PrState = "open" | "draft" | "merged" | "closed";
export const PR_STATES: readonly PrState[] = ["open", "draft", "merged", "closed"];

/** Every check passed, one failed, some are still running, or the PR has none. */
export type PrChecks = "passing" | "failing" | "pending" | "none";
export const PR_CHECKS: readonly PrChecks[] = ["passing", "failing", "pending", "none"];

/** What was last read of a PR. */
export interface PrStatus {
  state: PrState;
  checks: PrChecks;
  /** The branch it was merged into in place of the feature's, as the card and the rows show it (BUG-104). */
  elsewhere?: string | undefined;
}

/** What the card pane shows about a story's PR besides its link, which is the card's own `pr` field. */
export interface CardPr {
  /** The PR's state and checks as last read; null before the first read. */
  status: PrStatus | null;
  /**
   * Create PR is offered: GitHub is usable, the story is in review with no PR, or its PR went `elsewhere`, was closed
   * with its branch gone from GitHub (BUG-117) or had its feature `reverted` by the base, and none is being opened.
   */
  create: boolean;
  /** Featra is pushing the branch and opening the PR. */
  opening: boolean;
  /** Why the last try to open it failed, or the story's branch wasn't sent to the PR it has, else null. */
  note: string | null;
  /** The branch the PR was merged into in place of the feature's, which doesn't have the work (BUG-104). */
  elsewhere?: string;
  /** The PR is closed and gives way to a new one (BUG-117): Merge would only refuse it, so it isn't offered. */
  closedOff?: true;
  /** The base reverted the feature after the PR was merged: `sure`, or it only `seems` so (BUG-124). */
  reverted?: "sure" | "seems";
  /** What CI's test report proved for the PR's head (STORY-57), once read; absent until then. */
  report?: CiProof;
  /** Why the PR's state and the story's stage differ (STORY-79, pr-stage.ts); absent when they agree. */
  stageNote?: string;
}

/** What the card says of the criteria CI's test report didn't prove (STORY-57). */
export interface CiProof {
  /** AC numbers (1-based) a linked test of which failed. */
  failedAcs: number[];
  /** AC numbers whose linked tests passed or are missing from the report (absent, or skipped), with none failed. */
  missingAcs: number[];
  /** One line for each of them: `AC n:` and why. */
  reasons: string[];
  /** Why there was no report to read for the commit, else null. */
  note: string | null;
}

/**
 * Whether Featra can use GitHub for a project: a GitHub remote and a signed-in `gh`. Local mode otherwise, unless
 * `unknown`: then it couldn't tell, which is never taken for local mode (BUG-92).
 */
export interface GithubUse {
  usable: boolean;
  unknown?: true;
  /** One line on what is missing, for Project settings; null when usable. */
  missing: string | null;
}

export const GITHUB_COPY = {
  noRemote: "Local mode: no GitHub remote, so Featra opens no PRs.",
  noGh: "Local mode: the GitHub CLI (gh) isn't installed, so Featra opens no PRs.",
  signedOut: "Local mode: gh isn't signed in to GitHub, so Featra opens no PRs. Run gh auth login.",
  /** GitHub detection gave no clear answer: none within gh's time limit, or a failure (BUG-29, BUG-92). */
  unchecked: "Couldn't check GitHub. Open this page again to retry.",
} as const;

/** A link Featra may hand to the OS browser: an https URL with no spaces or quotes, else null. */
export function httpsLink(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^https:\/\/[^\s"'<>]+$/.test(raw)) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

/** A GitHub PR's URL, its repository's page captured: the one pattern for PR and CI run links. */
const GITHUB_PR = /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\/pull\/\d+$/;

/** The repository page of the GitHub PR at `prUrl`; null when `prUrl` isn't a strict GitHub PR URL. */
export const prRepoPage = (prUrl: string | null): string | null => GITHUB_PR.exec(prUrl ?? "")?.[1] ?? null;

/** Whether `url` is a link Featra may open for a GitHub Actions run in the repository of the PR at `prUrl`. */
export function isCiRunOf(prUrl: string | null, url: unknown): url is string {
  const repo = prRepoPage(prUrl);
  const link = httpsLink(url);
  return !!repo && !!link && link.startsWith(`${repo}/actions/runs/`) && /^\d+$/.test(link.slice(repo.length + 14));
}

/** A commit's checks page on GitHub: what a bug's proof from CI links to, as a bug has no PR (STORY-100). */
const GITHUB_COMMIT_CHECKS = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/commit\/[0-9a-f]{40,64}\/checks$/;

/** Whether `url` is a link Featra may open for the checks of one commit on GitHub. */
export const isCommitChecksLink = (url: unknown): url is string =>
  typeof url === "string" && GITHUB_COMMIT_CHECKS.test(url);

/**
 * Whether `url` is a commit's checks page Featra may keep for a card whose PR is at `prUrl`: any repository's for a card
 * with no PR (a bug), else only one in that PR's repository, as for a run.
 */
export function isCommitChecksOf(prUrl: string | null, url: unknown): url is string {
  if (!isCommitChecksLink(url)) return false;
  if (prUrl === null) return true;
  const repo = prRepoPage(prUrl);
  return !!repo && url.startsWith(`${repo}/commit/`);
}

/** The checks page of commit `sha` in `repo` (`owner/name`); null when either isn't one. */
export function commitChecksUrl(repo: string, sha: string): string | null {
  const url = `https://github.com/${repo}/commit/${sha}/checks`;
  return isCommitChecksLink(url) ? url : null;
}

/** The PR number in a PR's URL, or in a `pr` recorded as the number alone (`12`, `#12`); null when it has none. */
export function prNumber(pr: string): number | null {
  const m = /\/pull\/(\d+)(?:[/?#]|$)/.exec(pr) ?? /^#?(\d+)$/.exec(pr.trim());
  return m ? Number(m[1]) : null;
}

/** The chip's label: the PR number (`#14`), never the URL. */
export const prLabel = (url: string): string => {
  const n = prNumber(url);
  return n === null ? "PR" : `#${n}`;
};

export function normalizePrStatus(raw: unknown): PrStatus | null {
  if (!isRecord(raw) || !isOneOf(PR_STATES, raw.state)) return null;
  return {
    state: raw.state,
    checks: isOneOf(PR_CHECKS, raw.checks) ? raw.checks : "none",
    ...(typeof raw.elsewhere === "string" && raw.elsewhere ? { elsewhere: raw.elsewhere } : {}),
  };
}

const numbers = (v: unknown) =>
  Array.isArray(v) ? (v as unknown[]).filter((n): n is number => typeof n === "number" && Number.isInteger(n)) : [];
const texts = (v: unknown) =>
  Array.isArray(v) ? (v as unknown[]).filter((t): t is string => typeof t === "string") : [];

export function normalizeCiProof(raw: unknown): CiProof | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    failedAcs: numbers(raw.failedAcs),
    missingAcs: numbers(raw.missingAcs),
    reasons: texts(raw.reasons),
    note: typeof raw.note === "string" && raw.note ? raw.note : null,
  };
}

export function normalizeCardPr(raw: unknown): CardPr | undefined {
  if (!isRecord(raw)) return undefined;
  const report = normalizeCiProof(raw.report);
  return {
    status: normalizePrStatus(raw.status),
    create: raw.create === true,
    opening: raw.opening === true,
    note: typeof raw.note === "string" && raw.note ? raw.note : null,
    ...(typeof raw.elsewhere === "string" && raw.elsewhere ? { elsewhere: raw.elsewhere } : {}),
    ...(isOneOf(["sure", "seems"] as const, raw.reverted) ? { reverted: raw.reverted } : {}),
    ...(report ? { report } : {}),
    ...(typeof raw.stageNote === "string" && raw.stageNote ? { stageNote: raw.stageNote } : {}),
  };
}

export function normalizeGithubUse(raw: unknown): GithubUse {
  const r = isRecord(raw) ? raw : {};
  const usable = r.usable === true;
  return { usable, missing: !usable && typeof r.missing === "string" && r.missing ? r.missing : null };
}
