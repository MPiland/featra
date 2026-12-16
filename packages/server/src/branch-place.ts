/**
 * How Featra moves a branch to a commit that has the branch's old commit in its history (STORY-12, BUG-77, ADR 0069).
 * Where a checkout has the branch it fast-forwards there, so its files follow. Where none has, it moves the ref alone
 * with `update-ref <new> <old>`, then looks again: git can't move a ref only while no checkout has it, so a checkout
 * made in between would keep its files while its branch moved, and its next `commit -a` would undo the move. A
 * checkout found then whose files are still the old commit's has the branch moved back (`update-ref <old> <new>`), and
 * the write is refused as if that checkout had been found first.
 */
import { whileLocked } from "./card-commit.ts";
import type { Run } from "./git-run.ts";

/** What `place` runs: the platform's git, a git that moves something (ADR 0066), and the reads it needs. */
export interface PlaceGit {
  git: (root: string, args: string[]) => Promise<Run>;
  move: (root: string, args: string[]) => Promise<Run>;
  commitOf: (top: string, ref: string) => Promise<string | null>;
  checkoutOf: (top: string, branch: string) => Promise<string | null>;
}

/** "made" once the branch is at `commit`; "busy" or "checkedOut", with nothing changed, when it can't be. */
export type Placed = "made" | "busy" | "checkedOut";

/** Whether the checkout at `path` has `commit`'s files staged: it moved with the branch. */
async function stagedAt(g: PlaceGit, path: string, commit: string): Promise<boolean> {
  return (await g.git(path, ["diff-index", "--cached", "--quiet", commit, "--"])).code === 0;
}

/**
 * Moves `branch` from `old` to `commit`. Where a checkout has the branch it fast-forwards there; "busy", with nothing
 * changed, when git refuses (local changes in the way) or the branch moved meanwhile. When `bare`, a checkout that has
 * the branch is "checkedOut" and left alone. Once moved, the Work list's watches are told before it returns (ADR 0066).
 */
export async function place(
  g: PlaceGit,
  top: string,
  branch: string,
  commit: string,
  old: string,
  bare: boolean,
): Promise<Placed> {
  const ref = `refs/heads/${branch}`;
  const checkout = await g.checkoutOf(top, branch);
  if (checkout === null) {
    const moved = await whileLocked(() => g.move(top, ["update-ref", ref, commit, old]));
    if (moved.code !== 0) return "busy";
    // A checkout made since the first look (BUG-77): one that read the branch after the move has its files already.
    const late = await g.checkoutOf(top, branch);
    if (late === null || (await stagedAt(g, late, commit))) return "made";
    const back = await whileLocked(() => g.move(top, ["update-ref", ref, old, commit]));
    // Refused only when the branch moved on again, from that checkout: the move stands, and what came after is its own.
    if (back.code !== 0) return "made";
    return bare ? "checkedOut" : "busy";
  }
  if (bare) return "checkedOut";
  if ((await g.commitOf(checkout, "HEAD")) !== old) return "busy";
  const ff = ["merge", "--ff-only", "--no-stat", "--quiet", commit];
  return (await whileLocked(() => g.move(checkout, ff))).code === 0 ? "made" : "busy";
}
