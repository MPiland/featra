/**
 * The stories being ended now (STORY-12, STORY-58): merged into their feature or abandoned. Their session is about to
 * end, so it takes no message, Send back or Resume meanwhile, and one ending refuses the other. As one starts, `onEnding`
 * hears of it before the story's worktree can go: its dev server stops there (STORY-25), and starts again on demand if
 * the ending fails.
 *
 * A story whose agent is being stopped, with its turn ended before its card is marked, takes none of those either, nor a
 * merge: the ended turn isn't a finished one (BUG-115). It isn't an ending, and Abandon goes on.
 */
import { ABANDON_MESSAGES, MERGE_MESSAGES, STOP_MESSAGES } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { keyOf } from "./story-prs-seen.ts";

export type Ending = "merge" | "abandon";

/** What a message, Send back or Resume is told while the story ends this way. */
const busyMessage = (kind: Ending, id: string) =>
  kind === "merge" ? MERGE_MESSAGES.busy(id) : ABANDON_MESSAGES.busy(id);

/** What a second ending of the same kind is told while one runs. */
const runningMessage = (kind: Ending, id: string) =>
  kind === "merge" ? MERGE_MESSAGES.merging(id) : ABANDON_MESSAGES.abandoning(id);

export function createStoryEnding(onEnding: (dir: string, id: string) => void = () => {}) {
  const ending = new Map<string, { kind: Ending; over: Promise<void> }>();

  /** The stops under way of each story whose card isn't marked yet. */
  const stops = new Map<string, Set<symbol>>();

  /** Story `id`'s turn is being ended with its card unmarked, until the function returned is called. */
  function stopping(dir: string, id: string): () => void {
    const key = keyOf(dir, id);
    const mine = Symbol(id);
    const all = stops.get(key) ?? new Set();
    stops.set(key, all.add(mine));
    return () => {
      all.delete(mine);
      if (all.size === 0 && stops.get(key) === all) stops.delete(key);
    };
  }

  /** Why story `id` can't merge now, as it is being stopped; null when it isn't. */
  const stoppingNow = (dir: string, id: string): string | null =>
    stops.has(keyOf(dir, id)) ? STOP_MESSAGES.stopping(id) : null;

  /** Runs `work` as story `id`'s `kind` of ending; refused while another ending of it runs. */
  async function hold<T>(dir: string, id: string, kind: Ending, work: () => Promise<T>): Promise<T> {
    const key = keyOf(dir, id);
    const running = ending.get(key)?.kind;
    if (running !== undefined) {
      throw new ApiError(running === kind ? runningMessage(kind, id) : busyMessage(running, id));
    }
    let settle: (() => void) | undefined;
    ending.set(key, { kind, over: new Promise<void>((done) => (settle = done)) });
    try {
      onEnding(dir, id);
      return await work();
    } finally {
      ending.delete(key);
      settle?.();
    }
  }

  /** How story `id` is ending now, or null when it isn't. */
  const endingOf = (dir: string, id: string): Ending | null => ending.get(keyOf(dir, id))?.kind ?? null;

  /** Resolves once the ending of story `id` under way, if any, is over. */
  const over = async (dir: string, id: string): Promise<void> => ending.get(keyOf(dir, id))?.over;

  /** Why story `id` can't end now, as an ending of it runs; null when it can. */
  const endingNow = (dir: string, id: string): string | null => {
    const kind = endingOf(dir, id);
    return kind === null ? null : busyMessage(kind, id);
  };

  /** Why story `id`'s session takes no message, Send back or Resume now; null when it does. */
  const busy = (dir: string, id: string): string | null => endingNow(dir, id) ?? stoppingNow(dir, id);

  return { hold, endingOf, over, busy, endingNow, stopping, stoppingNow };
}

export type StoryEnding = ReturnType<typeof createStoryEnding>;
