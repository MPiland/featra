/**
 * Tries a project's merges again after one waited for something unfinished in a story's folder (BUG-98). Cancelling a
 * merge changes nothing that a scan or a watch sees, so nothing else would say that the story may merge now.
 */
import type { Timers } from "./inbox.ts";
import { keyOf } from "./story-prs-seen.ts";

/** Each try reads the project once, so it isn't done more often. */
export const FOLDER_RETRY_MS = 30_000;

export function createFolderRetry(timers: Timers, again: (dir: string) => void) {
  const waiting = new Map<string, unknown>();
  /** What was last logged of each story that waits. */
  const said = new Map<string, string>();
  /** The project is no longer watched. */
  const stop = (dir: string) => {
    if (waiting.has(dir)) timers.clear(waiting.get(dir));
    waiting.delete(dir);
    for (const key of said.keys()) if (key.startsWith(keyOf(dir, ""))) said.delete(key);
  };
  return {
    /** Story `id`'s merge waits for `why`: it is tried again later. Whether why is news. */
    stopped(dir: string, id: string, why: string): boolean {
      const news = said.get(keyOf(dir, id)) !== why;
      said.set(keyOf(dir, id), why);
      if (!waiting.has(dir)) {
        const run = () => {
          waiting.delete(dir);
          again(dir);
        };
        waiting.set(dir, timers.set(run, FOLDER_RETRY_MS, "auto-merge"));
      }
      return news;
    },
    /** Story `id`'s merge no longer waits. */
    answered: (dir: string, id: string) => void said.delete(keyOf(dir, id)),
    stop,
    close() {
      for (const dir of waiting.keys()) stop(dir);
    },
  };
}
