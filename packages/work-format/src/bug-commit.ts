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

/** One commit of a branch's first-parent history: itself, how many parents it has, the files it changed. */
export interface FirstParentCommit {
  commit: string;
  parents: number;
  files: string[];
}

/** How many commits back a bug's own commit is looked for. */
export const OWN_COMMIT_DEPTH = 200;

/** The `git log` arguments whose output `parseFirstParentLog` reads, for `ref`. */
export const firstParentLogArgs = (ref: string): string[] => [
  "log",
  "--first-parent",
  `-n${OWN_COMMIT_DEPTH}`,
  "--format=%x1e%H%x1f%P",
  "--name-only",
  "--no-renames",
  ref,
];

/** The commits of `firstParentLogArgs`' output, newest first. */
export function parseFirstParentLog(out: string): FirstParentCommit[] {
  return out.split("\x1e").flatMap((block) => {
    const [head = "", ...files] = block.split(/\r?\n/);
    const [commit = "", parents = ""] = head.split("\x1f");
    if (!/^[0-9a-f]{7,64}$/i.test(commit.trim())) return [];
    return [
      { commit: commit.trim(), parents: parents.split(" ").filter(Boolean).length, files: files.filter(Boolean) },
    ];
  });
}

/** Whether `c` changes cards and nothing else: one parent, and every file it changes under the cards folder. */
export const cardsOnly = (c: FirstParentCommit): boolean =>
  c.parents === 1 && c.files.length > 0 && c.files.every((f) => f.startsWith(`${CARDS_DIR}/`));

/**
 * The bug's own commit in `history` (newest first): the first that changes more than cards. When every commit read is
 * of cards alone, the oldest read; null for no history.
 */
export function ownCommit(history: readonly FirstParentCommit[]): string | null {
  return (history.find((c) => !cardsOnly(c)) ?? history.at(-1))?.commit ?? null;
}

/** What GitHub reports for one commit, as one verdict, and the names of what failed. */
export interface CommitChecks {
  verdict: PrChecks;
  failing: string[];
}

/** The entries of a GitHub list answer at `key` (`check_runs`, `statuses`); null when it isn't one. */
function listOf(raw: unknown, key: string): unknown[] | null {
  const list = isRecord(raw) ? raw[key] : undefined;
  return Array.isArray(list) ? list : null;
}

const nameOf = (entry: unknown): string => {
  if (!isRecord(entry)) return "";
  const name = typeof entry.name === "string" ? entry.name : entry.context;
  return typeof name === "string" ? name : "";
};

/**
 * Every check GitHub reports for a commit (the check runs and commit statuses REST answers) as one verdict: all must
 * pass, a failure wins over one still running, and none at all is `none`. Null when either answer can't be read.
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
  failing: (names: readonly string[]) => (names.length > 0 ? `Failed: ${names.join(", ")}` : ""),
} as const;
