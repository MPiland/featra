/**
 * Tries a project's merges again after one waited, for GitHub (BUG-92) or for something unfinished in a story's folder
 * (BUG-98): 15 seconds later, then twice as long each time, up to two minutes; every two minutes while the user has
 * something to do first, such as signing in.
 * What stops a story is logged when it changes, not at every try.
 */
import type { Timers } from "./inbox.ts";
import type { MergeWait } from "./merge-route.ts";
import { UNREAD_RETRY_MS } from "./pr-poller.ts";
import { keyOf } from "./story-prs-seen.ts";

export const RETRY_AT_MOST_MS = 120_000;

export function createMergeRetry(timers: Timers, again: (dir: string) => void) {
  const waiting = new Map<string, unknown>();
  /** How many tries in a row waited, by project. */
  const misses = new Map<string, number>();
  /** What was last logged of each story that waits. */
  const said = new Map<string, string>();

  const stop = (dir: string) => {
    if (waiting.has(dir)) timers.clear(waiting.get(dir));
    waiting.delete(dir);
    misses.delete(dir);
    for (const key of said.keys()) if (key.startsWith(keyOf(dir, ""))) said.delete(key);
  };

  return {
    /** Story `id`'s merge waits: it is tried again later. Whether why is news, or `at` which commit, when that counts. */
    stopped(dir: string, id: string, why: MergeWait, at = ""): boolean {
      const key = keyOf(dir, id);
      const now = `${at}|${why.retrying}`;
      const news = said.get(key) !== now;
      said.set(key, now);
      if (!waiting.has(dir)) {
        const missed = misses.get(dir) ?? 0;
        misses.set(dir, missed + 1);
        const wait = why.passes ? Math.min(RETRY_AT_MOST_MS, UNREAD_RETRY_MS * 2 ** missed) : RETRY_AT_MOST_MS;
        const run = () => {
          waiting.delete(dir);
          again(dir);
        };
        waiting.set(dir, timers.set(run, wait, "auto-merge"));
      }
      return news;
    },

    /** Story `id`'s merge didn't wait. */
    answered(dir: string, id: string) {
      said.delete(keyOf(dir, id));
      misses.delete(dir);
    },

    /** The project is no longer watched. */
    stop,

    close() {
      for (const dir of waiting.keys()) stop(dir);
    },
  };
}
