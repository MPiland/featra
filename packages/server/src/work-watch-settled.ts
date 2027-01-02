/**
 * When what a scan of a watch read has settled, so listeners may hear it (work-watch.ts). A scan can catch the project
 * mid-change: a writer has just emptied a card, a merge is rewriting git's config, or a worktree is being removed, whose
 * files git deletes before it forgets the worktree. So the watch looks again until nothing is new in that way. What
 * the last settled scan had too isn't new, so a card that stays broken, or a folder that stays missing, costs nothing.
 */
import { copyKey } from "@featra/work-format";
import type { Scan } from "./work-scan.ts";

/** What one scan gave, and what it failed with; null when it didn't. */
export interface Look {
  scan: Scan | null;
  failed: { err: unknown } | null;
}

/** The working-tree cards that couldn't be read or parsed, each with what was read. */
const unreadIn = ({ collected }: Scan) =>
  collected.copies.filter((c) => c.workingTree && !c.card).map((c) => `${copyKey(c.location, c.path)}\0${c.text}`);

const absentIn = ({ collected }: Scan) => [...collected.lost.values()].filter((l) => l.missing).map((l) => l.folder);

/** The cards of a last commit that their folder doesn't have, and the folders that aren't there. */
const lackedBy = (scan: Scan) => [...scan.collected.lacking, ...absentIn(scan), ...scan.away.values()];

/** What `of` gives for `scan` that it didn't give for `before`. */
const added = (of: (scan: Scan) => readonly string[], scan: Scan | null, before: Scan | null): string[] => {
  const was = new Set(before ? of(before) : []);
  return scan ? of(scan).filter((x) => !was.has(x)) : [];
};

/** The worktree folders that `scan` found missing and `before` didn't (BUG-157). */
export const newlyAbsent = (scan: Scan | null, before: Scan | null): string[] => added(absentIn, scan, before);

export interface Settling<L extends Look> {
  /** Scans. It goes by what git said for `known` unless `askGit` was called. */
  look: (known: Scan | null) => Promise<L>;
  askGit: () => void;
  /** Waits between two looks; false when there is to be no other, as the watch has ended. */
  wait: () => Promise<boolean>;
  /** Whether a scan that failed with `err` may succeed when tried again at once. */
  passing: (err: unknown) => boolean;
}

/**
 * Looks until what was read has settled, going by `before`, the last settled scan:
 * - one that failed is tried once more (BUG-25);
 * - so is one with a card it can't read that `before` read, or had other text in (BUG-24);
 * - one that lacks a folder, or a card its last commit has, that no look lacked yet has git asked again, as the worktree
 *   may be gone and the report of that lost (BUG-157). Each can be new only once, so this ends.
 */
export async function settled<L extends Look>(
  before: Scan | null,
  { look, askGit, wait, passing }: Settling<L>,
): Promise<L> {
  const lacked = new Set(before ? lackedBy(before) : []);
  let known = before;
  let failedOnce = false;
  let unreadOnce = false;
  for (;;) {
    const out = await look(known);
    if (out.failed) {
      if (failedOnce || !passing(out.failed.err)) return out;
      failedOnce = true;
    } else {
      known = out.scan;
      const lacks = out.scan ? lackedBy(out.scan).filter((x) => !lacked.has(x)) : [];
      const unread: boolean = !unreadOnce && added(unreadIn, out.scan, before).length > 0;
      if (!lacks.length && !unread) return out;
      unreadOnce ||= unread;
      for (const x of lacks) lacked.add(x);
      if (lacks.length) askGit();
    }
    if (!(await wait())) return out;
  }
}
