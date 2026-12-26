/**
 * The PR openings under way (story-prs.ts): one per story at a time, by Featra itself or by Create PR's click. An
 * opening and an ending of a story don't run together (BUG-97): none starts while the story is abandoned, Featra's own
 * waits for a merge under way, and a merge is refused while one runs. An abandon stops it and waits until it has
 * stopped, so no PR is left behind.
 */
import type { CardLane } from "./card-lane.ts";
import { ApiError } from "./api-error.ts";
import { PR_NOTES, type FoundPr, type GithubPrDeps } from "./github-prs.ts";
import type { StoryEnding } from "./story-ending.ts";
import { openStoryPr, PR_REFUSALS, STOPPED } from "./story-pr-open.ts";
import { recordPr } from "./story-pr-record.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export interface PrOpeningDeps {
  scan: (dir: string) => Promise<Scan | null>;
  lane: CardLane;
  now: () => Date;
  git: GithubPrDeps;
  ending?: Pick<StoryEnding, "endingOf" | "over" | "busy">;
  /** The note each story's card shows, by `keyOf`: why its last opening failed. */
  notes: Map<string, string>;
  /** Scans `dir` again, so the watchers see what changed. */
  shown: (dir: string) => Promise<unknown>;
  track: <T>(work: Promise<T>) => Promise<T>;
  /** Story `id` got `pr`, just before its card says so. */
  opened: (dir: string, id: string, pr: FoundPr) => void;
  /** Reads `dir`'s PRs again soon. */
  readSoon: (dir: string) => void;
}

/** How an opening ended: null once the story has a PR, `STOPPED` when it is to have none now, else why it failed. */
type Outcome = string | null | typeof STOPPED;

export function createPrOpening(deps: PrOpeningDeps) {
  const { scan, lane, now, git, ending, notes, shown, track, opened, readSoon } = deps;
  const running = new Map<string, { done: Promise<Outcome>; quiet: boolean }>();

  async function run(dir: string, id: string, own: boolean, quiet: boolean): Promise<Outcome> {
    const key = keyOf(dir, id);
    // Auto-merge's own tries are endings too, and end soon.
    if (own && ending?.endingOf(dir, id) === "merge") await ending.over(dir, id);
    const before = notes.get(key);
    if (!quiet) {
      notes.delete(key);
      await shown(dir);
    }
    let outcome: Outcome;
    try {
      const stopped = () => ending?.endingOf(dir, id) === "abandon";
      const pr = await openStoryPr(scan, dir, id, { own, stopped }, git);
      if (pr === null || typeof pr === "string" || pr === STOPPED) outcome = pr;
      else {
        opened(dir, id, pr);
        await recordPr({ scan, lane, now }, dir, id, pr.url);
        outcome = null;
      }
    } catch (err) {
      outcome = `${PR_NOTES.open}: ${err instanceof Error ? err.message : String(err)}`;
    }
    running.delete(key);
    if (typeof outcome === "string") notes.set(key, outcome);
    else notes.delete(key);
    if (!quiet || notes.get(key) !== before) await shown(dir);
    // A new PR's checks are read soon, not after the full interval.
    if (outcome === null) readSoon(dir);
    return outcome;
  }

  /** Starts one. A new try of Featra's own is `quiet`: the card goes on saying why the last one failed. */
  function start(dir: string, id: string, own: boolean): Promise<Outcome> {
    const key = keyOf(dir, id);
    const quiet = own && notes.has(key);
    const entry = { done: Promise.resolve<Outcome>(null), quiet };
    running.set(key, entry);
    entry.done = track(run(dir, id, own, quiet));
    return entry.done;
  }

  return {
    /**
     * Featra opens the PR story `id` is owed, unless it is being opened or the story abandoned. Never throws. One whose
     * story is being merged waits for that by itself: a read that waited too could wait for a merge that waits for it.
     */
    async own(dir: string, id: string): Promise<void> {
      const kind = ending?.endingOf(dir, id);
      if (running.has(keyOf(dir, id)) || kind === "abandon") return;
      const opening = start(dir, id, true);
      if (kind !== "merge") await opening;
    },

    /** Create PR's click: opens it, after the opening under way when that one opens none. Throws why it couldn't. */
    async click(dir: string, id: string): Promise<void> {
      const key = keyOf(dir, id);
      for (let first = running.get(key); first; first = running.get(key)) if ((await first.done) === null) return;
      const refuse = () => new ApiError(ending?.busy(dir, id) ?? PR_REFUSALS.notReady);
      if (ending?.endingOf(dir, id) === "abandon") throw refuse();
      const outcome = await start(dir, id, false);
      if (outcome === STOPPED) throw refuse();
      if (outcome !== null) throw new ApiError(outcome);
    },

    /** Whether story `id`'s PR is being opened. */
    has: (dir: string, id: string): boolean => running.has(keyOf(dir, id)),
    /** Whether its card says so: not for a new try by Featra itself. */
    shows: (dir: string, id: string): boolean => running.get(keyOf(dir, id))?.quiet === false,
    /** Resolves once no opening of story `id`'s PR is under way. */
    async settled(dir: string, id: string): Promise<void> {
      await running.get(keyOf(dir, id))?.done;
    },
  };
}
