/**
 * Tries a project's merges again after one waited, for GitHub (BUG-92) or for something unfinished in a story's folder
 * (BUG-98), or was refused for something that passes (BUG-97): 15 seconds later, then twice as long each time, up to
 * two minutes; every two minutes while the user has something to do first, such as signing in.
 * What stops a story is said once for each reason at each commit, not at every try.
 */
import type { Timers } from "./inbox.ts";
import { FolderWait, type MergeWait } from "./merge-route.ts";
import { UNREAD_RETRY_MS } from "./pr-poller.ts";
import { keyOf } from "./story-prs-seen.ts";

export const RETRY_AT_MOST_MS = 120_000;

export function createMergeRetry(timers: Timers, again: (dir: string) => void) {
  const waiting = new Map<string, unknown>();
  /** How many tries in a row waited, by project. */
  const misses = new Map<string, number>();
  /** What was said of each story that waited, at the commit it was at. */
  const said = new Map<string, { at: string | null; reasons: Set<string>; folder: boolean }>();

  /** Forgets what was said of `dir`'s stories, except those with a key in `kept`. */
  const only = (dir: string, kept: ReadonlySet<string>) => {
    for (const key of said.keys()) if (key.startsWith(keyOf(dir, "")) && !kept.has(key)) said.delete(key);
  };

  const stop = (dir: string) => {
    if (waiting.has(dir)) timers.clear(waiting.get(dir));
    waiting.delete(dir);
    misses.delete(dir);
    only(dir, new Set());
  };

  return {
    /** Story `id`'s merge waits: it is tried again later. Whether `why` is news at commit `at`. */
    stopped(dir: string, id: string, why: Pick<MergeWait, "retrying" | "passes">, at: string | null): boolean {
      const key = keyOf(dir, id);
      const before = said.get(key);
      const reasons = before?.at === at ? before.reasons : new Set<string>();
      const news = !reasons.has(why.retrying);
      said.set(key, { at, reasons: reasons.add(why.retrying), folder: why instanceof FolderWait });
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

    /** Whether story `id`'s last try at commit `at` waited for its folder. */
    waitedForFolder(dir: string, id: string, at: string | null): boolean {
      const last = said.get(keyOf(dir, id));
      return last?.at === at && last.folder;
    },

    /** A merge of `dir` didn't wait. */
    answered(dir: string) {
      misses.delete(dir);
    },

    /** Only the stories of `dir` with a key in `kept` can still merge there. */
    only,

    /** The project is no longer watched. */
    stop,

    close() {
      for (const dir of waiting.keys()) stop(dir);
    },
  };
}
