/**
 * When Featra may try again by itself to open a story's PR (BUG-97). Each try pushes, which runs the project's own
 * pre-push hook, perhaps its whole test suite, and asks GitHub again: so each failure for the same commit waits twice as
 * long as the one before. Only in memory: a restart starts afresh, as does a new commit.
 */
import { keyOf } from "./story-prs-seen.ts";

const FIRST_WAIT_MS = 60_000;
export const LONGEST_WAIT_MS = 30 * 60_000;

export function createPrTries(now: () => Date) {
  const failed = new Map<string, { head: string | null; times: number; until: number }>();
  return {
    /** Whether story `id`, whose branch is at `head`, is to wait before the next try. */
    waits(dir: string, id: string, head: string | null): boolean {
      const last = failed.get(keyOf(dir, id));
      return last !== undefined && last.head === head && now().getTime() < last.until;
    },
    failed(dir: string, id: string, head: string | null) {
      const last = failed.get(keyOf(dir, id));
      const times = last?.head === head ? last.times + 1 : 1;
      const wait = Math.min(FIRST_WAIT_MS * 2 ** (times - 1), LONGEST_WAIT_MS);
      failed.set(keyOf(dir, id), { head, times, until: now().getTime() + wait });
    },
    /** The next try of story `id`, or of every story of `dir`, needn't wait. */
    afresh(dir: string, id = "") {
      for (const key of failed.keys())
        if (id ? key === keyOf(dir, id) : key.startsWith(keyOf(dir, ""))) failed.delete(key);
    },
  };
}
