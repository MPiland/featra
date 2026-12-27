/**
 * How a story or a feature may merge (BUG-92, ADR 0074): one rule for every merge Featra makes. Its PR merges on GitHub
 * when GitHub is usable. It merges on this computer only when the project is known to be local for it: its checks run
 * here, it has no PR, and GitHub is known not to be usable. In every other case nothing merges, and the rule says what
 * GitHub needs first, so a check on CI that nobody read never counts as passed.
 */
import { shownChecksWhere } from "./checks.ts";
import type { ChecksWhere, GithubDetection } from "./checks-types.ts";
import { GITHUB_COPY, type GithubUse } from "./prs-types.ts";

/** What a merge needs of GitHub first, by what is missing. */
export type GithubNeed =
  /** Featra couldn't tell whether GitHub is usable: no answer in time, or a failure that isn't a clear answer. */
  | "unchecked"
  /** GitHub is usable, but didn't say whether the repo is public, so where its checks run isn't known. */
  | "visibility"
  | "signIn"
  | "install"
  /** The same two where choosing this computer for the checks would do too. */
  | "signInOrChoose"
  | "installOrChoose"
  /** The project has no GitHub remote, but the item has a PR, or its checks run on CI. */
  | "remoteForPr"
  | "remoteForCi";

export type MergeRoute = { via: "github"; checks: ChecksWhere } | { via: "local" } | { via: "none"; need: GithubNeed };

/** What a merge that waits on `need` says: `waiting` while Featra tries again itself, `click` to the user's own click. */
interface NeedCopy {
  waiting: string;
  click: string;
}

const both = (text: string): NeedCopy => ({ waiting: text, click: text });

export const GITHUB_NEEDS: Record<GithubNeed, NeedCopy> = {
  // The way out is for what no waiting ends: a token GitHub refuses, which reads the same as no connection.
  unchecked: {
    waiting: "Couldn't check GitHub. Trying again. If this goes on, run gh auth login.",
    click: "Couldn't check GitHub. Try again. If this goes on, run gh auth login.",
  },
  visibility: {
    waiting: "Couldn't tell if its checks run on CI. Trying again. Or choose in Project settings.",
    click: "Couldn't tell if its checks run on CI. Try again, or choose in Project settings.",
  },
  signIn: both("Sign in to GitHub first: run gh auth login."),
  install: both("Install the GitHub CLI (gh) and sign in to GitHub first."),
  signInOrChoose: both("Sign in to GitHub (run gh auth login), or choose where checks run in Project settings."),
  installOrChoose: both("Install the GitHub CLI (gh), or choose where checks run in Project settings."),
  remoteForPr: both("It has a PR, but the project has no GitHub remote. Add the remote first."),
  remoteForCi: both("Its checks run on CI, but the project has no GitHub remote. Add the remote first."),
};

/** Whether `need` may be gone the next time GitHub is asked, with nothing for the user to do. */
export const needPasses = (need: GithubNeed) => need === "unchecked" || need === "visibility";

/**
 * What the card of a story Featra owes a PR says while GitHub isn't usable (BUG-97); null when it is, and for a project
 * with no GitHub remote, which has no PRs.
 */
export function owedPrNote(use: GithubUse): string | null {
  if (use.usable || use.missing === GITHUB_COPY.noRemote) return null;
  const need = use.unknown ? "unchecked" : use.missing === GITHUB_COPY.noGh ? "install" : "signIn";
  return `Its PR isn't open yet. ${GITHUB_NEEDS[need].waiting}`;
}

const none = (need: GithubNeed): MergeRoute => ({ via: "none", need });

/** How an item whose PR is `pr` merges, in a project that chose `chosen` for its checks, by what GitHub answered. */
export function mergeRoute(
  { use, found }: { use: GithubUse; found: GithubDetection },
  chosen: ChecksWhere | null,
  pr: string | null,
): MergeRoute {
  // Usable with no remote found: the two answers are of different moments, so neither is gone by.
  if (use.unknown || found.unknown || (use.usable && !found.remote)) return none("unchecked");
  // Its own choice, else the default; null when only GitHub's silence decides it.
  const where = chosen ?? shownChecksWhere(found).where;
  if (use.usable) return where === null ? none("visibility") : { via: "github", checks: where };
  if (where === "local" && !pr) return { via: "local" };
  if (use.missing === GITHUB_COPY.noRemote) return none(pr ? "remoteForPr" : "remoteForCi");
  const choose = where === null && !pr;
  if (use.missing === GITHUB_COPY.noGh) return none(choose ? "installOrChoose" : "install");
  return none(choose ? "signInOrChoose" : "signIn");
}
