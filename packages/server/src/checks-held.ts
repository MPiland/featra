/**
 * Checks held back while it isn't known whether they run in CI or on this computer (BUG-97): the project hasn't chosen,
 * and GitHub doesn't say whether the repo is public. Running them here meanwhile could run a CI project's checks on the
 * user's computer. GitHub is asked again within seconds, then less often, until it answers or the user chooses a place
 * in Project settings; each card held then starts once. Shared by a story's checks and a bug's.
 */
import { whereKnown } from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { Timers } from "./inbox.ts";
import { createPrPoller } from "./pr-poller.ts";
import type { Scan } from "./work-scan.ts";

export interface HeldChecksDeps {
  settings: Pick<CheckSettings, "github">;
  timers: Timers;
  log: (message: string) => void;
  /** Asks for a run of card `id`, as for a new commit, or as Run checks does when `asked`. */
  request: (dir: string, id: string, asked: boolean) => Promise<unknown>;
}

/** What asking GitHub again for held checks is named on its timers. */
export const HELD_CHECKS_READS = "Held checks";
/** The longest wait between two tries, in minutes. */
const LONGEST_WAIT = 2;

export function createHeldChecks({ settings, timers, log, request }: HeldChecksDeps) {
  /** Each project's held cards, with whether someone asked for the run (Run checks). */
  const held = new Map<string, Map<string, boolean>>();
  const stops = new Map<string, () => void>();
  /** The projects open now: a run under way when its project is closed holds nothing back. */
  const open = new Set<string>();

  const drop = (dir: string) => {
    const cards = held.get(dir);
    held.delete(dir);
    stops.get(dir)?.();
    stops.delete(dir);
    return cards ?? new Map<string, boolean>();
  };
  const release = (dir: string) => {
    for (const [id, asked] of drop(dir)) void request(dir, id, asked);
  };

  const poller = createPrPoller({
    timers,
    log,
    what: HELD_CHECKS_READS,
    minutes: () => LONGEST_WAIT,
    refresh: async (dir) => {
      const known = whereKnown(await settings.github(dir));
      if (known) release(dir);
      return known ? undefined : "unread";
    },
  });

  return {
    /** Project `dir` is open. */
    serve: (dir: string) => void open.add(dir),
    /** Card `id`'s run waits until it is known where its project's checks run; false when the project is closed. */
    hold(dir: string, id: string, asked: boolean): boolean {
      if (!open.has(dir)) return false;
      const cards = held.get(dir) ?? new Map<string, boolean>();
      held.set(dir, cards.set(id, asked || cards.get(id) === true));
      if (!stops.has(dir)) stops.set(dir, poller.start(dir));
      return true;
    },
    /** A run of card `id` starts, so none is owed for it any more: it starts once, whoever asked first. */
    started(dir: string, id: string) {
      const cards = held.get(dir);
      if (cards?.delete(id) && cards.size === 0) drop(dir);
    },
    /** Project `dir` as its watch saw it now: once the user has chosen a place, what is held starts. */
    saw(dir: string, scan: Scan | null) {
      // Outside the scan's listeners, as a run scans again.
      if (held.has(dir) && scan && scan.collected.config.checksWhere !== null) queueMicrotask(() => release(dir));
    },
    /** Forgets what is held in project `dir`, closed. */
    forget(dir: string) {
      open.delete(dir);
      drop(dir);
    },
    /** Waits for the read in flight, if any. */
    idle: () => poller.idle(),
    close() {
      open.clear();
      for (const dir of held.keys()) drop(dir);
      poller.close();
    },
  };
}
