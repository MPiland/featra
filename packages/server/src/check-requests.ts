/**
 * The runs of a card's checks, asked for and shown (STORY-56), shared by a story's checks and a bug's (STORY-100): one
 * at a time per card, a request that arrives while one runs queues behind it (at most one, so a burst of commits runs
 * once more) and stops the one running when it replaces it (BUG-78), and what each card's pane shows. A project's
 * cards in review are watched, and one whose trigger (its stage and commit) changed is asked for; those already in
 * review when Featra starts are left as they are.
 */
import type { CardChecks } from "@featra/work-format";
import { plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

/**
 * A card the checks apply to: its id, and what a new run depends on. With `unread`, its owner's copy can't be read
 * now: whatever the checks last saw of it stands (BUG-24).
 */
export interface Reviewed {
  id: string;
  trigger: string;
  unread?: true;
}

/**
 * One run of card `id`: null when it ran (or settled), else why not. `stale` once a newer run was asked for; `asked`
 * when someone asked (Run checks). `signal` stops its commands; it is fired when a newer run is asked for and
 * `supersededWhen`'s test, which the run sets, says the newer one replaces it (BUG-78).
 */
export type Execute = (
  dir: string,
  id: string,
  run: {
    stale: () => boolean;
    asked: boolean;
    signal: AbortSignal;
    supersededWhen: (test: () => boolean | Promise<boolean>) => void;
  },
) => Promise<string | null>;

export const keyOf = (dir: string, id: string) => `${dir}\0${id}`;
export const blankChecks = (): CardChecks => ({ running: false, idle: null, last: null, failedAcs: [], note: null });

/** What a card says before why its checks couldn't run. */
const CHECKS_FAILED = "Checks couldn't run: ";

/** What the card says when `what` couldn't run because of `err`: why, in plain words. The system's own go to the log. */
export function checksFailed(what: string, err: unknown, log: (message: string) => void): string {
  const { message, detail = message } = plainError(err);
  log(`${what} failed: ${detail}`);
  return `${CHECKS_FAILED}${message}`;
}
const NONE: Execute = async () => null;
/** Why a run didn't run, or null when it did. */
type Refusal = string | null;
/** A card's runs in flight: one more is `pending`, `asked` or not; `refused` says why each run so far didn't, in order. */
interface Slot {
  pending: boolean;
  asked: boolean;
  settled: Promise<void>;
  refused: Refusal[];
  /** A newer run was asked for: the run in flight is stopped if its test says the newer one replaces it. */
  newer: () => void;
}

export function createCheckRequests(
  scan: (dir: string) => Promise<Scan | null>,
  log: (message: string) => void,
  what: string,
) {
  const states = new Map<string, CardChecks>();
  const slots = new Map<string, Slot>();
  let closed = false;
  let execute: Execute = NONE;
  /** What stops each run in flight: closing stops them all, those still waiting for a runner slot too. */
  const stops = new Set<AbortController>();
  const isClosed = () => closed;

  /** Shows `next` on card `id`'s pane, and tells the project's listeners. */
  const show = async (dir: string, id: string, next: CardChecks) => {
    states.set(keyOf(dir, id), next);
    if (!closed) await scan(dir);
  };

  /**
   * Asks for a run of card `id`; one already running makes this one wait behind it. Resolves once it has settled, with
   * why the run made for this request didn't run (the first to start after it), whatever ran behind it.
   */
  function request(dir: string, id: string, asked = false): Promise<string | null> {
    // Once closed nothing new runs: a watch's last scan, or a poller's last read, may still ask.
    if (closed) return Promise.resolve(null);
    const key = keyOf(dir, id);
    // The run this request makes, by its place among the slot's runs: one that waits gets the next, so a Run checks
    // behind a run nobody asked for still hears why its own was refused.
    const answer = (s: Slot, run: number) => s.settled.then(() => s.refused[run] ?? null);
    const slot = slots.get(key);
    if (slot) {
      slot.pending = true;
      slot.asked ||= asked;
      slot.newer();
      return answer(slot, slot.refused.length + 1);
    }
    const mine: Slot = { pending: false, asked, settled: Promise.resolve(), refused: [], newer: () => {} };
    mine.settled = (async () => {
      do {
        const now = mine.asked;
        mine.pending = false;
        mine.asked = false;
        const stop = new AbortController();
        stops.add(stop);
        let superseded: (() => boolean | Promise<boolean>) | null = null;
        mine.newer = () => {
          const test = superseded;
          if (!test) return;
          void Promise.resolve()
            .then(test)
            .then(
              (replaced) => replaced && stop.abort(),
              (err: unknown) => log(`${what} for ${id} couldn't tell whether a newer run replaces it: ${String(err)}`),
            );
        };
        const supersededWhen = (test: () => boolean | Promise<boolean>) => {
          superseded = test;
          // A newer run asked for before the test was set is weighed now.
          if (mine.pending) mine.newer();
        };
        let refusal: Refusal;
        try {
          refusal = await execute(dir, id, {
            stale: () => mine.pending,
            asked: now,
            signal: stop.signal,
            supersededWhen,
          });
        } catch (err) {
          const note = checksFailed(`${what} for ${id}`, err, log);
          // A run that threw must not leave the card saying it is still running.
          states.set(key, {
            ...(states.get(key) ?? blankChecks()),
            running: false,
            idle: null,
            note,
          });
          await scan(dir).catch(() => null);
          refusal = null;
        }
        stops.delete(stop);
        mine.newer = () => {};
        mine.refused.push(refusal);
      } while (mine.pending && !isClosed());
      slots.delete(key);
    })();
    slots.set(key, mine);
    return answer(mine, 0);
  }

  // What each project's cards were last seen as, so a stage or commit that changed starts a run and nothing else does.
  const seen = new Map<string, string>();

  /** Watches `dir`'s cards in review, as `pick` reads them; returns how to stop. */
  async function watch(dir: string, observe: WorkWatches["observe"], pick: (scan: Scan | null) => Reviewed[]) {
    let baseline = true;
    const consider = (items: Reviewed[]) => {
      const present = new Set(items.map((s) => keyOf(dir, s.id)));
      for (const key of seen.keys()) {
        if (!key.startsWith(`${dir}\0`) || present.has(key)) continue;
        seen.delete(key);
        // A card that left review has no checks to show (one still running is cleared when it ends).
        if (!slots.has(key)) states.delete(key);
      }
      for (const s of items) {
        if (s.unread) continue;
        const key = keyOf(dir, s.id);
        const changed = seen.get(key) !== s.trigger;
        seen.set(key, s.trigger);
        if (changed && !baseline) void request(dir, s.id);
      }
    };
    const { value, stop } = await observe(dir, pick, consider);
    consider(value);
    baseline = false;
    return stop;
  }

  return {
    states,
    slots,
    show,
    request,
    watch,
    /** Sets the run each request makes (once, before any request). */
    runs: (run: Execute) => {
      execute = run;
    },
    isClosed,
    /** Waits for the runs in flight. */
    idle: async () => {
      while (slots.size) await Promise.all([...slots.values()].map((s) => s.settled));
    },
    close: () => {
      closed = true;
      for (const stop of stops) stop.abort();
    },
  };
}

export type CheckRequests = ReturnType<typeof createCheckRequests>;
