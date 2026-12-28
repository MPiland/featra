/**
 * Approving or rejecting a draft (STORY-51, ADR 0023): the only two ways out of draft. Each is one method that runs in
 * the card lane and reads the draft fresh inside it, so a second approve (or an approve after a reject) finds the draft
 * already gone from `draft` and is refused. The draft is the feature and every story under it, and each must be
 * untracked and owned by main's checkout, else the action is refused and names the story. Approve commits only the
 * draft's own card files, as it read or wrote them (checkout-commit.ts, BUG-99), so neither what else the user has staged
 * or edited, nor what another program writes in the draft meanwhile, is ever swept in; it never pushes and the repo's
 * hooks run. It is all or nothing: if anything fails the card files go back byte for byte, but for one another program
 * wrote since, and the index entries of those paths as they were (draft-restore.ts). Reject deletes the draft's files, and only when git tracks
 * none of them. Each git command waits out another git process that holds a lock it needs, such as a `git status`
 * beside it, and an approve that fails anyway is written to the app's log (BUG-31).
 */
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import {
  approvalMessage,
  draftStories,
  locationLabel,
  MAIN,
  notDraftReason,
  parseCard,
  planApproval,
  serializeCard,
  toIso,
  type Card,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { commitFiles } from "./checkout-commit.ts";
import { OPERATIONS, readCheckout } from "./checkout-read.ts";
import { locationKey } from "./collect.ts";
import { deleteDraft, reasonsSaid, restoreDraft, unrestoredSaid, type Touched } from "./draft-restore.ts";
import {
  GIT_BUSY,
  GitBusy,
  GitFailure,
  LOCK_WAITS,
  lockedOut,
  runGit,
  runPatiently,
  type GitOptions,
  type Run,
} from "./git-run.ts";
import { loggedError, plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";

export const REVIEW_MESSAGES = {
  notProject: "This folder isn't a Featra project in git.",
  noMain: (base: string) => `The project isn't on ${base}. Switch it back to ${base}, then try again.`,
  detached: (base: string) => `The project isn't on any branch. Switch it to ${base} first.`,
  empty: (base: string) => `${base} has no commits yet. Make a first commit, then try again.`,
  noBranch: (base: string) => `There's no ${base} branch. Create it, or set baseBranch in .featra/config.yaml.`,
  midOperation: (what: string) => `Main is in the middle of a ${what}. Finish or abort it, then try again.`,
  notOwned: (id: string) => `${id} isn't in the project's main folder.`,
  storyElsewhere: (story: string, where: string, id: string) => `${story} is in ${where}; move it out of ${id} first.`,
  storyTracked: (story: string, id: string) => `${story} is already in git; move it out of ${id} first.`,
  tracked: (id: string, paths: readonly string[]) =>
    `${id} can't be deleted: git tracks ${paths.join(", ")}. Remove them with git instead.`,
  changed: (id: string) => `${id} changed while it was being approved. Try again.`,
  left: (paths: readonly string[]) => `Another program changed ${paths.join(", ")} meanwhile, so it was left as it is.`,
  commit: (id: string, why: string) => `Couldn't approve ${id}; nothing was changed. ${why}`,
  busy: (id: string) => `Couldn't approve ${id}; nothing was changed. ${GIT_BUSY}`,
  reject: (id: string, why: string) => `Couldn't reject ${id}; nothing was changed. ${why}`,
  /** `restore` names the cards, and says why. */
  rejectAndRestore: (id: string, restore: string) =>
    `Couldn't reject ${id}, and some of its cards that were deleted couldn't be put back: ${restore}`,
  commitAndRestore: (id: string, why: string, restore: string) =>
    `Couldn't approve ${id}, and putting things back failed too, so check git status. ${why} ${restore}`,
} as const;

export interface DraftReviewDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The lane every card write goes through; the server shares one. */
  lane?: CardLane;
  /** The git command (default `git`). */
  gitCommand?: string;
  /** How git is run (default `runGit`; tests change the disk between its runs). */
  gitRun?: typeof runGit;
  /** How a card reaches disk: the approved feature, or one a failed reject puts back. Default: atomically. */
  write?: (file: string, text: string | Buffer) => Promise<void>;
  /** The app's log: an approve that fails, not one refused, is written there (BUG-31). */
  log?: (message: string) => void;
  /** The waits between tries while another git holds the index lock (default `LOCK_WAITS`). */
  lockWaits?: readonly number[];
}

export interface ApproveResult {
  /** The commit's short id. */
  commit: string;
}

export interface RejectResult {
  /** How many card files were deleted. */
  removed: number;
}

/** A card file the draft owns: where it is and exactly what it holds now. */
interface Held {
  card: Card;
  path: string;
  file: string;
  bytes: Buffer;
}

/** Throws if any held file is no longer exactly as it was read: someone edited it, so nothing is written over it. */
async function unchanged(files: readonly Held[], id: string): Promise<void> {
  const current = await Promise.all(files.map((f) => readFile(f.file).catch(() => null)));
  if (files.some((f, i) => !current[i]?.equals(f.bytes))) throw new ApiError(REVIEW_MESSAGES.changed(id));
}

export function createDraftReview({
  scan: scanDir,
  read = scanDir,
  now,
  lane = createCardLane(),
  gitCommand = "git",
  gitRun = runGit,
  write = writeAtomic,
  log = () => {},
  lockWaits = LOCK_WAITS,
}: DraftReviewDeps) {
  const platform = (root: string, args: string[], options?: GitOptions) => gitRun(gitCommand, root, args, options);
  const git = (root: string, args: string[], options?: GitOptions) =>
    runPatiently((dir, a) => platform(dir, a, options), root, args, lockWaits);
  const must = async (root: string, args: string[]): Promise<Run> => {
    const r = await git(root, args);
    if (r.code !== 0) throw new GitFailure(`git ${args[0] ?? ""}`, r);
    return r;
  };

  /** Throws unless main's checkout is on the base branch (with a commit, when `needCommit`) and not mid-operation. */
  async function checkMain(top: string, base: string, scan: Scan, needCommit: boolean): Promise<void> {
    const where = await must(top, ["rev-parse", ...OPERATIONS.flatMap(([name]) => ["--git-path", name])]);
    const paths = where.stdout.split(/\r?\n/).filter(Boolean);
    const busy = OPERATIONS.find((_, i) => existsSync(resolve(top, paths[i] ?? "")));
    if (busy) throw new ApiError(REVIEW_MESSAGES.midOperation(busy[1]));
    const head = await git(top, ["symbolic-ref", "-q", "HEAD"]);
    if (head.code !== 0) throw new ApiError(REVIEW_MESSAGES.detached(base));
    const branch = head.stdout.trim().replace(/^refs\/heads\//, "");
    if (branch !== base) {
      const exists = scan.collected.git.branches.some((b) => b.name === base);
      throw new ApiError(exists ? REVIEW_MESSAGES.noMain(base) : REVIEW_MESSAGES.noBranch(base));
    }
    if (needCommit && (await git(top, ["rev-parse", "--verify", "-q", "HEAD"])).code !== 0)
      throw new ApiError(REVIEW_MESSAGES.empty(base));
  }

  /** The paths git knows (tracked, or staged). */
  async function known(root: string, paths: readonly string[]): Promise<Set<string>> {
    const r = await must(root, ["ls-files", "-z", "--", ...paths]);
    return new Set(r.stdout.split("\0").filter(Boolean));
  }

  /**
   * The draft in a fresh scan, read from disk: main's checkout, and the card file of the feature and of every story
   * under it. Each card is parsed from the bytes read here, not taken from the scan, so what is written is what was
   * on disk. Refuses a story that isn't in main's checkout, naming it.
   */
  async function hold(dir: string, id: string, needCommit: boolean) {
    const scan = await read(dir);
    const top = scan?.collected.git.trees[0]?.path;
    if (!scan || !top) throw new ApiError(REVIEW_MESSAGES.notProject);
    const base = scan.collected.config.baseBranch;
    await checkMain(top, base, scan, needCommit);
    const root = scan.collected.roots.get(locationKey(MAIN));
    if (!root) throw new ApiError(REVIEW_MESSAGES.noMain(base));
    const cards = scan.resolution.cards.map((c) => c.card);
    const refusal = notDraftReason(
      cards.find((c) => c.id === id),
      id,
    );
    if (refusal !== null) throw new ApiError(refusal);
    const ids = [id, ...draftStories(id, cards).map((s) => s.id)];
    const files = await Promise.all(
      ids.map(async (cardId): Promise<Held> => {
        const found = ownedIn(scan, cardId);
        const here = found && locationKey(found.owned.owner) === locationKey(MAIN) && found.root === root;
        if (!found || !here) {
          throw new ApiError(
            found && cardId !== id
              ? REVIEW_MESSAGES.storyElsewhere(cardId, locationLabel(found.owned.owner), id)
              : REVIEW_MESSAGES.notOwned(cardId),
          );
        }
        const file = fileIn(root, found.owned.path);
        const bytes = await readFile(file);
        return { card: parseCard(bytes.toString("utf8"), found.owned.path), path: found.owned.path, file, bytes };
      }),
    );
    const tracked = await known(
      root,
      files.map((f) => f.path),
    );
    return { root, base, files, tracked };
  }

  async function approve(dir: string, id: string): Promise<ApproveResult> {
    const { root, base, files, tracked } = await hold(dir, id, true);
    const plan = planApproval(
      id,
      files.map((f) => f.card),
      toIso(now()),
    );
    if (!plan.ok) throw new ApiError(plan.error);
    const held = (card: Card): Held => {
      const found = files.find((f) => f.card.id === card.id);
      if (!found) throw new ApiError(REVIEW_MESSAGES.notOwned(card.id));
      return found;
    };
    // A live story git already tracks isn't part of the draft: it can't be approved with it.
    for (const story of plan.keep) {
      if (tracked.has(held(story).path)) throw new ApiError(REVIEW_MESSAGES.storyTracked(story.id, id));
    }
    // A cancelled story git already tracks goes into the commit as Cancelled; one it never saw is deleted.
    const dropped = plan.drop.map(held);
    const drop = dropped.filter((f) => !tracked.has(f.path));
    const kept = [held(plan.feature), ...plan.keep.map(held), ...dropped.filter((f) => tracked.has(f.path))];
    const approved = serializeCard(plan.feature);
    const own = kept.map((f) => ({ path: f.path, text: f.card.id === id ? approved : f.bytes, was: f.bytes }));
    const commit = kept.map((f) => f.path);
    const at = await readCheckout(platform, root, base, own);
    await unchanged(files, id);
    // Whether the index may hold some of the draft: `git add` can stage some paths and then fail (on an ignored one),
    // so only an add another git kept out of the index leaves it as it was (BUG-31).
    let staged = false;
    let made: string;
    try {
      await write(held(plan.feature).file, approved);
      await Promise.all(drop.map((f) => rm(f.file, { force: true })));
      const added = await git(root, ["add", "-A", "--", ...commit]);
      staged = !lockedOut(added);
      if (added.code !== 0) throw new GitFailure("git add", added);
      made = (await commitFiles(platform, at, approvalMessage(plan.feature))).commit;
    } catch (err) {
      const [why, logged] = [plainError(err).message, loggedError(err)];
      const touched = files.map((f): Touched => {
        const ours = f.card.id === id ? approved : drop.includes(f) ? null : f.bytes.toString();
        return { path: f.path, file: f.file, bytes: f.bytes, ours };
      });
      const { left, failed } = await restoreDraft(git, root, touched, staged ? commit : [], at.index);
      const said = (reason: string, of: (e: unknown) => string) =>
        failed ? REVIEW_MESSAGES.commitAndRestore(id, reason, of(failed)) : REVIEW_MESSAGES.commit(id, reason);
      const message = said(why, (e) => plainError(e).message);
      const forLog = said(logged, loggedError);
      const others = left.length > 0 ? ` ${REVIEW_MESSAGES.left(left)}` : "";
      // The log keeps the system's own words; the pane says it plainly, in one line when git was only busy.
      log(`Approve ${id} failed: ${forLog}${others}`);
      const busy = !failed && err instanceof GitFailure && (err instanceof GitBusy || lockedOut(err.run));
      throw new ApiError(`${busy ? REVIEW_MESSAGES.busy(id) : message}${others}`);
    }
    await scanDir(dir);
    return { commit: (await must(root, ["rev-parse", "--short", made])).stdout.trim() };
  }

  async function reject(dir: string, id: string): Promise<RejectResult> {
    const { files, tracked } = await hold(dir, id, false);
    if (tracked.size) throw new ApiError(REVIEW_MESSAGES.tracked(id, [...tracked]));
    const failed = await deleteDraft(files, write);
    if (failed) {
      const { errs, unrestored } = failed;
      const said = (of: (e: unknown) => string) =>
        unrestored.length === 0
          ? REVIEW_MESSAGES.reject(id, reasonsSaid(errs, of))
          : REVIEW_MESSAGES.rejectAndRestore(id, unrestoredSaid(unrestored, of, ...errs));
      throw new ApiError(
        said((e) => plainError(e).message),
        said(loggedError),
      );
    }
    await scanDir(dir);
    return { removed: files.length };
  }

  return {
    /** Approves draft feature `id`: marks it approved and commits its cards to main, unpushed. */
    approve: (dir: string, id: string): Promise<ApproveResult> => lane.exclusive(() => approve(dir, id)),
    /** Rejects draft feature `id`: deletes its feature and story files, which git must not track. */
    reject: (dir: string, id: string): Promise<RejectResult> => lane.exclusive(() => reject(dir, id)),
  };
}

export type DraftReview = ReturnType<typeof createDraftReview>;
