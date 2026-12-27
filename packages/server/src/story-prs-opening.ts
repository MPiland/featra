/**
 * The PR openings under way (story-prs.ts): one per story at a time, by Featra itself or by Create PR's click. An
 * opening and an ending of a story don't run together (BUG-97): none starts while the story is abandoned, Featra's own
 * waits for a merge under way, and a merge is refused until the PR is on the card. An abandon stops it, its push
 * included, and waits until it is over, so no PR is left behind. So does the end of the project's watch.
 */
import { ownedIn } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import { ApiError } from "./api-error.ts";
import { OPENING_LIMITS, runRemote, type RemoteLimits } from "./git-remote.ts";
import { PR_NOTES, thrownNote, type FoundPr, type GithubPrDeps } from "./github-prs.ts";
import type { StoryEnding } from "./story-ending.ts";
import { openStoryPr, PR_REFUSALS, STOPPED } from "./story-pr-open.ts";
import type { PushReach } from "./story-pr-push.ts";
import { recordPr } from "./story-pr-record.ts";
import { createPrTries } from "./story-pr-tries.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export interface PrOpeningDeps {
  scan: (dir: string) => Promise<Scan | null>;
  lane: CardLane;
  now: () => Date;
  git: GithubPrDeps;
  ending?: Pick<StoryEnding, "endingOf" | "over" | "busy">;
  /** The time limits of what an opening sends. */
  limits?: RemoteLimits;
  /** The note each story's card shows, by `keyOf`: why its last opening failed. */
  notes: Map<string, string>;
  /** Scans `dir` again, so the watchers see what changed. */
  shown: (dir: string) => Promise<unknown>;
  track: <T>(work: Promise<T>) => Promise<T>;
  /** Story `id` got `pr`, just before its card says so. */
  opened: (dir: string, id: string, pr: FoundPr) => void;
  /** Sends story `id`'s commits to the PR it has now, or says that the PR has commits its branch lacks. */
  pushAgain: (dir: string, id: string, reach: PushReach) => Promise<void>;
  /** Reads `dir`'s PRs again soon. */
  readSoon: (dir: string) => void;
}

/** How an opening ended: null once the story has a PR, `STOPPED` when it is to have none now, else why it failed. */
type Outcome = string | null | typeof STOPPED;

interface Opening {
  done: Promise<Outcome>;
  quiet: boolean;
  /** The PR is on the story's card; what is left is sending it commits made meanwhile. */
  onCard: boolean;
  stop: AbortController;
}

export function createPrOpening(deps: PrOpeningDeps) {
  const { scan, lane, now, git, ending, notes, shown, track, opened, pushAgain, readSoon } = deps;
  const running = new Map<string, Opening>();
  const tries = createPrTries(now);

  /** Opens it, or adopts the one GitHub has. */
  async function attempt(dir: string, id: string, own: boolean, entry: Opening, replaces?: string): Promise<Outcome> {
    const { signal } = entry.stop;
    const stopped = () => signal.aborted;
    const { askMs, pushMs } = deps.limits ?? OPENING_LIMITS;
    // After a click git may first ask the user to sign in, which takes longer than the remote's answer.
    const limits = { askMs: own ? askMs : Math.max(askMs, pushMs), pushMs };
    const send = (cwd: string, args: string[]) =>
      runRemote(git.gitCommand ?? "git", cwd, args, { signal, limits, prompts: !own });
    const pr = await openStoryPr(scan, dir, id, { own, replaces, stopped, run: send }, git);
    if (pr === null || pr === STOPPED) return pr;
    if (typeof pr === "string") return pr;
    opened(dir, id, pr);
    try {
      await recordPr({ scan, lane, now }, dir, id, pr.url, replaces);
    } catch (err) {
      return thrownNote(PR_NOTES.unrecorded, err, id, git.log);
    }
    entry.onCard = true;
    notes.delete(keyOf(dir, id));
    await pushAgain(dir, id, { run: send, stopped });
    return null;
  }

  /** Whether story `id` has a PR on its card, other than the one to be replaced. */
  async function hasPr(dir: string, id: string, replaces?: string): Promise<boolean> {
    const pr = ownedIn(await scan(dir).catch(() => null), id)?.owned.card.pr;
    return Boolean(pr) && pr !== replaces;
  }

  async function run(dir: string, id: string, own: boolean, entry: Opening, replaces?: string): Promise<Outcome> {
    const { quiet } = entry;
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
      outcome = await attempt(dir, id, own, entry, replaces);
    } catch (err) {
      outcome = thrownNote(entry.onCard ? PR_NOTES.push : PR_NOTES.open, err, id, git.log);
    }
    // Someone put another PR on the card meanwhile: why this one didn't open is no news.
    if (typeof outcome === "string" && !entry.onCard && (await hasPr(dir, id, replaces))) outcome = null;
    running.delete(key);
    if (typeof outcome === "string") notes.set(key, outcome);
    if (!quiet || notes.get(key) !== before) await shown(dir);
    // A new PR's checks are read soon, not after the full interval.
    if (outcome === null) readSoon(dir);
    return outcome;
  }

  /** Starts one. A new try of Featra's own is `quiet`: the card goes on saying why the last one failed. */
  function start(dir: string, id: string, own: boolean, replaces?: string): Promise<Outcome> {
    const key = keyOf(dir, id);
    const quiet = own && notes.has(key);
    const entry: Opening = { done: Promise.resolve(null), quiet, onCard: false, stop: new AbortController() };
    running.set(key, entry);
    entry.done = track(run(dir, id, own, entry, replaces));
    return entry.done;
  }

  return {
    /**
     * Featra opens the PR story `id` is owed, its branch at `head`, unless it is being opened, the story abandoned, or
     * the last try for that commit failed too recently. Never throws. One whose story is being merged waits for that by
     * itself, so it holds up no other story's.
     */
    async own(dir: string, id: string, head: string | null): Promise<void> {
      const kind = ending?.endingOf(dir, id);
      if (running.has(keyOf(dir, id)) || kind === "abandon" || tries.waits(dir, id, head)) return;
      const opening = start(dir, id, true).then((outcome) => {
        if (typeof outcome === "string") tries.failed(dir, id, head);
      });
      if (kind !== "merge") await opening;
    },

    /**
     * Create PR's click: opens it, in the place of `replaces` when the card has that one, after the opening under way
     * when that one opens none. Throws why it couldn't.
     */
    async click(dir: string, id: string, replaces?: string): Promise<void> {
      const key = keyOf(dir, id);
      tries.afresh(dir, id);
      for (let first = running.get(key); first; first = running.get(key)) if ((await first.done) === null) return;
      const refuse = () => new ApiError(ending?.busy(dir, id) ?? PR_REFUSALS.notReady);
      if (ending?.endingOf(dir, id) === "abandon") throw refuse();
      const outcome = await start(dir, id, false, replaces);
      if (outcome === STOPPED) throw refuse();
      if (outcome !== null) throw new ApiError(outcome);
    },

    /** The next try of story `id`, or of each of `dir`'s, doesn't wait for the failures before it. */
    afresh: (dir: string, id?: string) => tries.afresh(dir, id),
    /** Whether story `id` waits for its PR to open: not once it is on the card, as nothing opens after that. */
    opens: (dir: string, id: string): boolean => running.get(keyOf(dir, id))?.onCard === false,
    /** Whether its card says so: not for a new try by Featra itself. */
    shows: (dir: string, id: string): boolean => running.get(keyOf(dir, id))?.quiet === false,
    /** Stops the opening of story `id`'s PR, if any, and resolves once it is over: a PR it made is on the card then. */
    async stop(dir: string, id: string): Promise<void> {
      const opening = running.get(keyOf(dir, id));
      opening?.stop.abort();
      await opening?.done;
    },
    /** Project `dir` is served no more: its openings stop. */
    drop(dir: string) {
      tries.afresh(dir);
      for (const [key, opening] of running) if (key.startsWith(keyOf(dir, ""))) opening.stop.abort();
    },
  };
}
