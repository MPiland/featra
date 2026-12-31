/**
 * How Featra moves a branch to a commit that has the branch's old commit in its history (STORY-12, BUG-77, ADR 0069).
 * Where a checkout has the branch it fast-forwards there, so its files follow. Where none has, it moves the ref alone
 * with `update-ref <new> <old>`, then looks again: git can't move a ref only while no checkout has it, so a checkout
 * made in between would keep its files while its branch moved, and its next `commit -a` would undo the move. A
 * checkout found then whose files are still the old commit's has the branch moved back (`update-ref <old> <new>`), and
 * the write is refused as if that checkout had been found first.
 */
import { ApiError } from "./api-error.ts";
import { needFolder } from "./folder-missing.ts";
import { failed, failedRun, GIT_BUSY, lockHeld, saysBusy, type Run } from "./git-run.ts";

/** What `place` runs: the platform's git, a git that moves something (ADR 0066), and the reads it needs. */
export interface PlaceGit {
  git: (root: string, args: string[]) => Promise<Run>;
  /** Waits while another git holds a lock it needs (BUG-34). */
  move: (root: string, args: string[]) => Promise<Run>;
  commitOf: (top: string, ref: string) => Promise<string | null>;
  checkoutOf: (top: string, branch: string) => Promise<string | null>;
}

/**
 * "made" once the branch is at `commit`, or has moved past it and still has it in its history; "busy" or "checkedOut",
 * with nothing changed, when it can't be. When the branch can't be put back as it was, `place` throws instead.
 */
export type Placed = "made" | "busy" | "checkedOut";

/** The paths a git `-z` name list holds. */
const names = (r: Run) => (r.code === 0 ? r.stdout.split("\0").filter(Boolean) : null);

/**
 * Whether the checkout at `path` has staged what `commit` changed from `old`, so its files moved with the branch.
 * Other staged files it carries (a `git switch` keeps them) don't count. A checkout git can't run in, as one removed
 * since it was listed, hasn't.
 */
async function movedWith(g: PlaceGit, top: string, path: string, old: string, commit: string): Promise<boolean> {
  try {
    const changed = names(await g.git(top, ["diff-tree", "--name-only", "-r", "-z", old, commit]));
    const differs = names(await g.git(path, ["diff-index", "--cached", "--name-only", "-z", commit]));
    if (changed === null || differs === null) return false;
    const staged = new Set(differs);
    return changed.every((p) => !staged.has(p));
  } catch {
    return false;
  }
}

/** Whether `a` is in `b`'s history (or is `b`). */
const isAncestor = async (g: PlaceGit, top: string, a: string, b: string) =>
  (await g.git(top, ["merge-base", "--is-ancestor", a, b])).code === 0;

/**
 * Moves `branch` from `old` to `commit`. Where a checkout has the branch it fast-forwards there; "busy", with nothing
 * changed, when git refuses (local changes in the way) or the branch moved meanwhile. When `bare`, a checkout that has
 * the branch is "checkedOut" and left alone. A checkout of the branch made while it moved, whose files aren't
 * `commit`'s, has the branch moved back and the write refused the same way (BUG-77); when the branch can't be moved
 * back, and hasn't moved on from `commit` since, it throws, as it does when the checkout's folder is missing (BUG-102).
 * Once moved, the Work list's watches are told before it
 * returns (ADR 0066). `still` is asked last, right before the command that moves it: whether to move it at all (BUG-122).
 */
export async function place(
  g: PlaceGit,
  top: string,
  branch: string,
  commit: string,
  old: string,
  bare: boolean,
  still: () => Promise<boolean> = async () => true,
): Promise<Placed> {
  const ref = `refs/heads/${branch}`;
  const refused = bare ? "checkedOut" : "busy";
  const checkout = await g.checkoutOf(top, branch);
  if (checkout === null) {
    const moving = ["update-ref", ref, commit, old];
    if (!(await still())) return refused;
    const moved = await g.move(top, moving);
    if (moved.code !== 0) return notMoved(moving, moved);
    // A checkout made since the first look (BUG-77): one that read the branch after the move has its files already.
    const late = await g.checkoutOf(top, branch);
    if (late === null || (await movedWith(g, top, late, old, commit))) return "made";
    const back = await g.move(top, ["update-ref", ref, old, commit]);
    if (back.code === 0) return refused;
    // Not moved back: it stands only once that checkout has moved the branch on from it, keeping it.
    const now = await g.commitOf(top, ref);
    if (now === old) return refused;
    if (now !== null && now !== commit && (await isAncestor(g, top, commit, now))) return "made";
    throw failed(`git update-ref (moving ${branch} back from under a checkout at ${late})`, back);
  }
  if (bare) return "checkedOut";
  needFolder(checkout, top);
  if ((await g.commitOf(checkout, "HEAD")) !== old) return "busy";
  const ff = ["merge", "--ff-only", "--no-stat", "--quiet", commit];
  if (!(await still())) return refused;
  const forwarded = await g.move(checkout, ff);
  return forwarded.code === 0 ? "made" : notMoved(ff, forwarded);
}

/** `place`'s refusal when another git kept a lock it needs for as long as `move` waited: `GIT_BUSY` (BUG-34). */
export class BranchBusy extends ApiError {
  constructor(r: Run) {
    super(GIT_BUSY, r.stderr.trim());
  }
}

/**
 * Why `git <args>` didn't move the branch: "busy" (local changes in the way, or the branch moved meanwhile), or, when
 * another git kept a lock it needs for as long as `move` waited, `BranchBusy`, thrown, so nobody is told to commit or
 * stash what isn't there (BUG-34). A lock git may not create ("Permission denied") is thrown in git's own words.
 */
function notMoved(args: string[], r: Run): "busy" {
  if (saysBusy(args, r)) throw new BranchBusy(r);
  if (lockHeld(args, r)) throw failedRun(args, r, false);
  return "busy";
}

/**
 * `work`, a write through `place`, with a `BranchBusy` answered as `soft`: for the callers that already had a later
 * try for a branch that couldn't take a write (a card settled on a later read, checks recorded on the next), where a
 * held lock is one more such moment, not a failure (BUG-34).
 */
export async function busyAs<T>(work: Promise<T>, soft: T): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof BranchBusy) return soft;
    throw err;
  }
}
