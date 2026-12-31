/**
 * The one path check evidence takes to a card (ADR 0004): local runs (STORY-56) and a PR's CI checks (STORY-11) both
 * write it here, on the story's owner copy, by `system`, read fresh inside the card lane. A result read for a commit
 * the story's branch has since moved past is dropped there (STORY-98): an Accept that committed knowledge withdrew
 * Verified, and a run or read that started before it must not give Verified back for the commit before.
 *
 * A bug's evidence (STORY-100, ADR 0068) is for its own commit, not its branch's tip, and where no checkout has its
 * branch it is recorded by a commit of its card alone, which leaves that own commit where it was.
 */
import {
  bugChecksApply,
  checksApply,
  doneAnywayWhy,
  evidenceState,
  isMerged,
  checksRecordedMessage,
  codeCommitArgs,
  laterCommitsArgs,
  loggedCommit,
  newestMergeArgs,
  SAME_CODE_LIMIT,
  sameCodeArgs,
  parseCard,
  serializeCard,
  toIso,
  withCheckEvidence,
  type Card,
  type CheckOutcome,
  type OwnedCard,
  type ProjectConfig,
} from "@featra/work-format";
import { busyAs } from "./branch-place.ts";
import { doneReadFromCi } from "./bug-open.ts";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import { branchTip } from "./github-prs.ts";
import { recordKept, type KeptEvidenceDeps } from "./kept-evidence.ts";
import { keptAfterMerge } from "./kept-folder.ts";
import { branchOf } from "./knowledge-branch.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export interface EvidenceDeps {
  scan: (dir: string) => Promise<Scan | null>;
  lane: CardLane;
  now: () => Date;
  gitCommand?: string;
  /** Records it on a merged story too where no checkout has its feature's branch (BUG-131). */
  git?: MergeGit;
  /** Records it on both cards of a merged story whose folder is still there (BUG-145): of a run on this computer. */
  both?: KeptEvidenceDeps;
  /** With `both`: the run is known to be of what was merged (merged-run.ts). */
  counts?: boolean;
}

/** How often a record is tried again when its branch moved, or was checked out, while it was written. */
const TRIES = 3;

/**
 * Commits `change` of `owned`'s card, as its branch's tip has it, on that branch, which no checkout has, with `message`:
 * `<id>: checks recorded` unless given, of its card alone. False when it can't be, or `change` answers null; "again" when the branch
 * moved, was checked out, or was held meanwhile.
 */
export async function recordOnBranch(
  git: MergeGit,
  scan: Scan,
  owned: OwnedCard,
  change: (card: Card) => Card | null,
  message: (id: string) => string = checksRecordedMessage,
): Promise<boolean | "again"> {
  const top = scan.collected.paths.top;
  const branch = branchOf(scan, owned);
  const tip = await git.commitOf(top, `refs/heads/${branch}`);
  const shown = tip && (await git.git(top, ["show", `${tip}:${owned.path}`]));
  if (!tip || !shown || shown.code !== 0) return false;
  const card = parseCard(shown.stdout);
  const next = change(card);
  if (next === null) return false;
  if (next === card) return true;
  const input = { path: owned.path, text: serializeCard(next), message: message(card.id) };
  // A held lock that outlasted the wait is tried again by the caller, as a branch that moved is (BUG-34).
  const made = await busyAs(git.commitCardOn(top, branch, input, { parent: tip, bare: true }), "busy");
  return made === "made" || made === "same" || (made === "missing" ? false : "again");
}

/**
 * Records `outcome` on story `id`; false when the story isn't in review (or isn't there), or `readAt`, the commit the
 * outcome was read for (its `head` unless given), isn't its branch's tip now, and nothing is written. With `readAt`
 * null it is of what was merged, so where the branch is doesn't matter. A story the user marked done anyway (BUG-133)
 * takes a pass and what is proven until its feature is on main; another failure is no news on it.
 */
export const recordEvidence = async (...args: Parameters<typeof recordStory>): Promise<boolean> =>
  (await recordStory(...args)) === true;

/** `recordEvidence`; "unjudged", with nothing written, for a merged story's run in its folder that isn't known to count. */
export function recordStory(
  { scan, lane, now, gitCommand, git, both, counts = false }: EvidenceDeps,
  dir: string,
  id: string,
  outcome: CheckOutcome,
  readAt: string | null | undefined = outcome.head,
): Promise<boolean | "unjudged"> {
  return lane.exclusive(async () => {
    for (let i = 0; i < TRIES; i++) {
      const current = await scan(dir);
      const found = ownedIn(current, id);
      const config = current?.collected.config;
      if (!current || !found || !config) return false;
      const { card, owner, ownerUnread } = found.owned;
      const anyway = (of: Card) => owner.kind !== "main" && doneAnywayWhy(of, config) !== null;
      if (!checksApply(card, config) && !anyway(card)) return false;
      if (readAt) {
        const tip = await branchTip(dir, card.branch, { gitCommand });
        if (tip !== null && tip !== readAt) return false;
      }
      if (both && !counts && owner.kind === "worktree" && isMerged(card)) return "unjudged";
      const change = (from: Card) => {
        const news = outcome.passed === false && anyway(from) ? { ...outcome, passed: null } : outcome;
        return withCheckEvidence(from, config, news, "system", toIso(now()));
      };
      const applies = (from: Card) => isMerged(from) && (checksApply(from, config) || anyway(from));
      const kept = both ? keptAfterMerge(found) : null;
      if (both && kept) {
        // One further on in the feature takes no checks any more: the folder's card then becomes that one.
        const joined = (from: Card) => (applies(from) ? change(from) : from);
        if ((await recordKept(both, current, kept, card, joined, i === TRIES - 1)) === "again") continue;
        return true;
      }
      if (found.root) {
        const next = change(card);
        if (next !== card) await writeAtomic(fileIn(found.root, found.owned.path), serializeCard(next));
        return true;
      }
      if (!git || !isMerged(card) || owner.kind !== "feature" || ownerUnread) return false;
      const done = await recordOnBranch(git, current, found.owned, (from) => (applies(from) ? change(from) : null));
      if (done !== "again") return done;
    }
    return false;
  });
}

/**
 * A bug's own commit as its project reads now: `unread` when the project couldn't be read, `gone` when its card isn't
 * there, else the commit (null when its branch has none, or git couldn't say).
 */
export type OwnNow = "unread" | "gone" | { commit: string | null };

/**
 * Whether a run of a bug's checks at `own` is replaced by its own commit as read `now` (BUG-78): another commit, or the
 * card gone. A read that failed, or a commit git couldn't give, replaces nothing: the run goes on.
 */
export const ownMovedFrom = (own: string, now: OwnNow) =>
  now === "gone" || (typeof now === "object" && now.commit !== null && now.commit !== own);

/** The own commit of bug `owned` (ADR 0068): the newest on its branch that changes more than cards; null when gone. */
export async function ownCommitOf(git: MergeGit, scan: Scan, owned: OwnedCard): Promise<string | null> {
  return ownCommitAt(git, scan.collected.paths.top, `refs/heads/${branchOf(scan, owned)}`);
}

type ScanDir = (dir: string) => Promise<Scan | null>;

/**
 * What replaces a run of bug `id`'s checks at `own` (BUG-78), for `supersededWhen`: its own commit, read again through
 * `scanDir` (`OwnNow`), weighed by `ownMovedFrom`.
 */
export function ownMovedWhen(scanDir: ScanDir, git: MergeGit, dir: string, id: string, own: string) {
  return async () => {
    const scan = await scanDir(dir);
    const found = scan ? ownedIn(scan, id) : null;
    const now: OwnNow = !scan ? "unread" : found ? { commit: await ownCommitOf(git, scan, found.owned) } : "gone";
    return ownMovedFrom(own, now);
  };
}

/**
 * The own commit at `ref` (ADR 0068): the newest first-parent commit that changes more than cards, or a merge newer
 * than it. Null when the branch is gone or has commits of cards alone: never a commit of cards.
 */
export async function ownCommitAt(git: MergeGit, top: string, ref: string): Promise<string | null> {
  const logged = async (args: string[]) => {
    const out = await git.git(top, args);
    return out.code === 0 ? loggedCommit(out.stdout) : null;
  };
  const code = await logged(codeCommitArgs(ref));
  return (await logged(newestMergeArgs(ref, code))) ?? code;
}

/**
 * The commits after `own` on `ref`'s first-parent history whose code is `own`'s, nearest first and at most
 * `SAME_CODE_LIMIT` (ADR 0068): each differs from it in cards alone, so CI's checks on it speak for `own`. CI reports
 * only on pushed heads, and a fix pushed with a commit of cards on top has its checks there.
 */
export async function sameCodeCommits(git: MergeGit, top: string, own: string, ref: string): Promise<string[]> {
  const later = await git.git(top, laterCommitsArgs(own, ref));
  if (later.code !== 0) return [];
  const commits = later.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, SAME_CODE_LIMIT);
  const same: string[] = [];
  for (const commit of commits) {
    if ((await git.git(top, sameCodeArgs(own, commit))).code !== 0) break;
    same.push(commit);
  }
  return same;
}

/**
 * Records `outcome` on bug `id` (ADR 0068): written where its branch is checked out, else committed on the branch as
 * `<id>: checks recorded`, of its card alone. False, writing nothing, when it isn't in review, or `readAt` (its
 * `head` unless given) isn't its own commit now. `done`: CI's verdict on a bug Done on this computer's verdict, for the
 * commit that verdict was for, whatever its own commit is now, while its feature is still open (a failure reopens it).
 */
export function recordBugEvidence(
  { scan, lane, git, now }: Omit<EvidenceDeps, "gitCommand"> & { git: MergeGit },
  dir: string,
  id: string,
  outcome: CheckOutcome,
  readAt: string | undefined = outcome.head,
  done = false,
) {
  const change = (card: Card, config: ProjectConfig) =>
    withCheckEvidence(card, config, outcome, "system", toIso(now()));
  return lane.exclusive(async () => {
    for (let i = 0; i < TRIES; i++) {
      const current = await scan(dir);
      const found = ownedIn(current, id);
      const config = current?.collected.config;
      if (!current || !found || found.owned.ownerUnread || !config) return false;
      const { owner } = found.owned;
      const applies = (card: Card) =>
        done
          ? doneReadFromCi(current, { card, owner }, true) && evidenceState(card).checkedHead === readAt
          : bugChecksApply(card, config);
      if (!applies(found.owned.card)) return false;
      const own = done ? readAt : await ownCommitOf(git, current, found.owned);
      if (!own || (readAt && own !== readAt)) return false;
      if (found.root) {
        const next = change(found.owned.card, config);
        if (next !== found.owned.card) await writeAtomic(fileIn(found.root, found.owned.path), serializeCard(next));
        return true;
      }
      const recorded = (card: Card) => (applies(card) ? change(card, config) : null);
      const made = await recordOnBranch(git, current, found.owned, recorded);
      if (made !== "again") return made;
    }
    return false;
  });
}
