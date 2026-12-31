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
/** What a story still waits for after so many tries on the timer isn't just passing: at least 105 seconds (BUG-118). */
const LASTS_AFTER = 3;

/** What was said of a story that waited: at commit `at`, and what it waits for now, since which of the timer's tries. */
interface Said {
  at: string | null;
  reasons: Set<string>;
  folder: boolean;
  now: string;
  since: number;
}

export function createMergeRetry(timers: Timers, again: (dir: string) => void) {
  const waiting = new Map<string, unknown>();
  /** How many tries in a row waited, by project. */
  const misses = new Map<string, number>();
  /** What was said of each story that waited, at the commit it was at. */
  const said = new Map<string, Said>();
  /** How often the timer had a project's merges tried again. */
  const rounds = new Map<string, number>();

  /** Forgets what was said of `dir`'s stories, except those with a key in `kept`. */
  const only = (dir: string, kept: ReadonlySet<string>) => {
    for (const key of said.keys()) if (key.startsWith(keyOf(dir, "")) && !kept.has(key)) said.delete(key);
  };

  const stop = (dir: string) => {
    if (waiting.has(dir)) timers.clear(waiting.get(dir));
    waiting.delete(dir);
    misses.delete(dir);
    rounds.delete(dir);
    only(dir, new Set());
  };

  return {
    /**
     * Story `id`'s merge waits: it is tried again later. Whether `why` is news at commit `at`. A try that never `looked`
     * at the story's folder, as one refused by a Stop, says nothing of it: a wait for it goes on (BUG-127).
     */
    stopped(
      dir: string,
      id: string,
      why: Pick<MergeWait, "message" | "retrying" | "passes">,
      at: string | null,
      looked = true,
    ): boolean {
      const key = keyOf(dir, id);
      const before = said.get(key);
      const reasons = before?.at === at ? before.reasons : new Set<string>();
      const news = !reasons.has(why.retrying);
      const folder = why instanceof FolderWait;
      const goesOn = before?.at === at && before.folder && !folder && !looked;
      const now = goesOn ? before.now : why.message;
      const since = before?.at === at && before.now === now ? before.since : (rounds.get(dir) ?? 0);
      said.set(key, { at, reasons: reasons.add(why.retrying), folder: folder || goesOn, now, since });
      if (!waiting.has(dir)) {
        const missed = misses.get(dir) ?? 0;
        misses.set(dir, missed + 1);
        const wait = why.passes ? Math.min(RETRY_AT_MOST_MS, UNREAD_RETRY_MS * 2 ** missed) : RETRY_AT_MOST_MS;
        const run = () => {
          waiting.delete(dir);
          rounds.set(dir, (rounds.get(dir) ?? 0) + 1);
          again(dir);
        };
        waiting.set(dir, timers.set(run, wait, "auto-merge"));
      }
      return news;
    },

    /** Whether story `id`'s last try at commit `at` that looked at its folder waited for it. */
    waitedForFolder(dir: string, id: string, at: string | null): boolean {
      const last = said.get(keyOf(dir, id));
      return last?.at === at && last.folder;
    },

    /** Whether story `id` has waited for the same thing at commit `at` for several tries on the timer. */
    lasts(dir: string, id: string, at: string | null): boolean {
      const last = said.get(keyOf(dir, id));
      return last?.at === at && (rounds.get(dir) ?? 0) - last.since >= LASTS_AFTER;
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

export type MergeRetry = ReturnType<typeof createMergeRetry>;
