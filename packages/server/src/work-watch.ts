/**
 * Keeps each watched project's Work list current (ADR 0016). File-system watches on every working tree's `.featra`
 * and on git's refs and worktree list trigger a rescan, debounced and one at a time; listeners hear only lists that
 * changed. A rescan reuses what git said last time unless a git target fired, so a card edit runs no git. Featra's own
 * moves in the repository (own-commits.ts, BUG-61) count as a git target firing, as a watcher can hear them late. Watches are shared per folder and end when the last listener
 * stops. A scan that fails, or reads a card a writer has just emptied, is tried once more when that settles; one that
 * fails again keeps the last good list, with the problem (BUG-24, BUG-25). One that failed on a broken worktree
 * registration has waited for it already, so it isn't tried again at once (BUG-111).
 */
import { watch } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { copyKey, EMPTY_WORK_LIST, errorMessage, type WorkList } from "@featra/work-format";
import { ProjectUnread } from "./api-error.ts";
import { brokenRegistration } from "./git-run.ts";
import { onOwnCommit } from "./own-commits.ts";
import { plainError } from "./plain-error.ts";
import { timed } from "./slow-log.ts";
import type { Scan, Scanner } from "./work-scan.ts";
import { RECURSIVE, targetsOf, watchTargets, type WatchFolder, type WatchSet } from "./work-watch-targets.ts";

export type WorkListener = (list: WorkList) => void;

/** What one listener takes from a scan: the Work list, or one card's view (ADR 0017). */
export type ScanPick<T> = (scan: Scan | null, list: WorkList) => T;

export interface WorkWatches {
  /** Starts or joins the watch on `dir`: answers with the list now, then calls `listener` with each change. */
  watch: (dir: string, listener: WorkListener) => Promise<{ list: WorkList; stop: () => void }>;
  /** Like `watch`, for what `pick` takes from each scan: answers with it now, then each time its JSON changes. */
  observe: <T>(dir: string, pick: ScanPick<T>, listener: (value: T) => void) => Promise<{ value: T; stop: () => void }>;
  /**
   * Scans `dir` now: through its watch when watched, so every listener hears it (BUG-6); else a full scan. A watched
   * scan that failed is null, as for a folder that is no project.
   */
  scan: (dir: string) => Promise<Scan | null>;
  /** `scan` for an action that says why it can't go on: refused with the scan's own error when it failed (BUG-111). */
  read: (dir: string) => Promise<Scan | null>;
  /** The last good scan of a watched `dir`, after any in flight, scanning nothing (STORY-72); else a full scan. */
  shown: (dir: string) => Promise<Scan | null>;
  /** Scans a watched `dir` with git read again, also when nothing reported a change there (BUG-129); else nothing. */
  fresh: (dir: string) => Promise<void>;
  /**
   * Something a pick reads besides the scan changed (STORY-69): every listener of `dir` hears its last scan again, with
   * no new scan, after any scan in flight. Nothing for a folder nobody watches.
   */
  repush: (dir: string) => void;
  /** From then on `scan` and `shown` answer null and `read` refuses, scanning nothing (BUG-137). */
  close: () => void;
}

/** How long a burst of file events settles before the rescan. */
export const SETTLE_MS = 50;

/** What the user is told when a project couldn't be read, before why. */
const CARDS_UNREAD = "Can't read the project's cards.";
const CLOSING = new Error("Featra is closing.");

/** `err`, which a scan failed with, as an action is refused with it: plain words, and the system's own for the log. */
function unread(err: unknown): never {
  const { message, detail } = plainError(err);
  throw new ProjectUnread(`${CARDS_UNREAD} ${message}`, detail);
}

/** Refuses what would go on while Featra closes, as a read of the project is refused from then on. */
export const refuseClosing = (): never => unread(CLOSING);

/** What a scan is called in the host's log when it is slow: one that reads git, or one that reuses the last. */
export const scanName = (withGit: boolean) => `Work scan ${withGit ? "with" : "without"} git`;

/** Hears every scan; it decides itself whether anything it cares about changed. */
type ScanListener = (scan: Scan | null, list: WorkList) => void;

/** What one scan of a watch gave: on a failure, the last good scan and its list with the problem. */
interface Outcome {
  scan: Scan | null;
  list: WorkList;
  /** What the scan failed with; null when it didn't. */
  failed: { err: unknown } | null;
}

/** The working-tree cards `scan` couldn't read or parse, each with what it read. */
const unreadable = (scan: Scan | null) =>
  new Set(
    scan?.collected.copies
      .filter((c) => c.workingTree && !c.card)
      .map((c) => `${copyKey(c.location, c.path)}\0${c.text}`),
  );

/**
 * Whether `scan` read a working-tree card it couldn't read or parse that `before` read fine, as when a writer has
 * emptied it to write the new text (BUG-24). A card broken the same way as before is settled: it is a problem.
 */
const unsettled = (scan: Scan | null, before: Scan | null) => {
  const was = unreadable(before);
  return [...unreadable(scan)].some((c) => !was.has(c));
};

interface Entry extends WatchSet {
  dir: string;
  listeners: Set<ScanListener>;
  queue: Promise<Outcome>;
  /** The scan queued and not started yet: a new ask joins it rather than queue another (BUG-44). */
  pending: Promise<Outcome> | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  closed: boolean;
  /** The last scan, whose git state the next rescan reuses unless `gitChanged`. */
  last: Scan | null;
  /** The repository's shared git folder, as soon as a scan finds it: what Featra's own moves name it by. */
  common: string | null;
}

export type { WatchFolder };

export function createWorkWatches(
  scanner: Scanner,
  log: (message: string) => void,
  watchFolder: WatchFolder = watch,
  recursive = RECURSIVE,
): WorkWatches {
  const entries = new Map<string, Entry>();
  let closed = false;

  const { rewatch, watchGit } = watchTargets<Entry>(watchFolder, (e) => trigger(e), recursive);

  // Featra's own move is a git change the watcher may hear late, or never: the next scan reads git, so the writer's own
  // read right after sees it, and one is triggered, so listeners see it too. Read when that scan starts, so one queued
  // and not started yet reads git too. A watch whose scan hasn't found its repository yet, or a move Featra couldn't
  // place, is taken as its own (BUG-61).
  const stopHearing = onOwnCommit((common, why) => {
    if (common === null) log(`Featra moved a ref it couldn't place, so every watch reads git again: ${why ?? ""}`);
    for (const e of entries.values()) {
      if (common !== null && e.common !== null && e.common !== common) continue;
      e.gitChanged = true;
      trigger(e);
    }
  });

  /** One scan. One that fails keeps the last good scan and list, with the problem added (BUG-25). */
  const attempt = async (e: Entry): Promise<Outcome> => {
    // Taken before the scan: a git event while it runs marks the next one.
    const reuse = e.gitChanged ? undefined : e.last?.collected.git;
    e.gitChanged = false;
    try {
      const scan = await timed(log, scanName(reuse === undefined), () =>
        scanner.scan(e.dir, reuse, (paths) => {
          e.common = resolve(paths.common);
          return watchGit(e, paths.common, reuse !== undefined);
        }),
      );
      e.last = scan;
      return { scan, list: scan?.list ?? EMPTY_WORK_LIST, failed: null };
    } catch (err) {
      e.gitChanged = true;
      log(`work scan failed: ${errorMessage(err)}`);
      const kept = e.last?.list ?? EMPTY_WORK_LIST;
      // Git's stderr can run to several lines; the first says what failed.
      const why = errorMessage(err).split(/\r?\n/)[0];
      const list = { ...kept, problems: [...kept.problems, `Can't read the cards: ${why}`] };
      return { scan: e.last, list, failed: { err } };
    }
  };

  const scanOnce = async (e: Entry): Promise<Outcome> => {
    // A scan queued before the watch ended would start after the scanner closed and reopen its index (BUG-6).
    if (e.closed) return { scan: e.last, list: e.last?.list ?? EMPTY_WORK_LIST, failed: null };
    const before = e.last;
    let out = await attempt(e);
    // A scan that failed, or read a card a writer outside Featra had emptied, is likely caught mid-change (a merge
    // rewriting git's config, an editor saving): it is looked at once more when that settles, before anyone hears it.
    const again = out.failed ? !brokenRegistration(out.failed.err) : unsettled(out.scan, before);
    if (again && !e.closed) {
      await pause(SETTLE_MS);
      if (!e.closed) out = await attempt(e);
    }
    if (e.closed) return out;
    // An edit between the scan's read and a new watcher starting was heard by nobody: look once more (BUG-12).
    if (await rewatch(e, targetsOf(e.dir, e.last))) trigger(e);
    if (e.closed) return out;
    for (const listener of e.listeners) listener(out.scan, out.list);
    return out;
  };

  /**
   * A scan that starts after this call: the one queued and not started yet, else a new one. Asks that come while a
   * scan runs share the next one, so they don't queue a scan each, each running git (BUG-44).
   */
  const run = (e: Entry): Promise<Outcome> => {
    if (e.pending) return e.pending;
    const go = () => {
      e.pending = null;
      return scanOnce(e);
    };
    const next: Promise<Outcome> = e.queue.then(go, go);
    e.pending = next;
    e.queue = next;
    return next;
  };

  function trigger(e: Entry) {
    if (e.closed) return;
    clearTimeout(e.timer);
    e.timer = setTimeout(() => void run(e), SETTLE_MS);
  }

  const end = (e: Entry) => {
    e.closed = true;
    clearTimeout(e.timer);
    for (const w of e.watchers.values()) w.close();
    e.watchers.clear();
    entries.delete(e.dir);
  };

  const observe = async <T>(dir: string, pick: ScanPick<T>, listener: (value: T) => void) => {
    let e = entries.get(dir);
    if (!e) {
      e = {
        dir,
        listeners: new Set(),
        watchers: new Map(),
        queue: Promise.resolve({ scan: null, list: EMPTY_WORK_LIST, failed: null }),
        pending: null,
        timer: undefined,
        closed: false,
        last: null,
        common: null,
        gitChanged: true,
      };
      entries.set(dir, e);
    }
    const entry = e;
    // Join before the first scan, so another listener stopping meanwhile can't end the entry under us (BUG-5).
    // Scans before our own answer are left to that answer.
    let answered = false;
    let last: string | undefined;
    const own: ScanListener = (scan, list) => {
      if (!answered) return;
      const next = pick(scan, list);
      const json = JSON.stringify(next);
      if (json === last) return;
      last = json;
      listener(next);
    };
    entry.listeners.add(own);
    const first = await run(entry);
    const value = pick(first.scan, first.list);
    last = JSON.stringify(value);
    answered = true;
    return {
      value,
      stop: () => {
        entry.listeners.delete(own);
        if (!entry.listeners.size && !entry.closed) end(entry);
      },
    };
  };

  /** What an action decides on: a scan from now, failed once closed, also while it ran: the next would open the index again. */
  const scanned = async (dir: string): Promise<Pick<Outcome, "scan" | "failed">> => {
    const e = entries.get(dir);
    const out = closed ? null : e ? await run(e) : { scan: await scanner.scan(dir), failed: null };
    return closed || !out ? { scan: null, failed: { err: CLOSING } } : out;
  };

  return {
    async watch(dir, listener) {
      const { value, stop } = await observe(dir, (_scan, list) => list, listener);
      return { list: value, stop };
    },
    observe,
    async scan(dir) {
      const out = await scanned(dir);
      // An action needs the cards as they are now: the last good scan kept for display won't do.
      return out.failed ? null : out.scan;
    },
    async read(dir) {
      const out = await scanned(dir).catch(unread);
      return out.failed ? unread(out.failed.err) : out.scan;
    },
    async shown(dir) {
      const e = entries.get(dir);
      return closed ? null : e ? e.queue.then(() => e.last) : scanner.scan(dir);
    },
    async fresh(dir) {
      const e = entries.get(dir);
      if (!e) return;
      e.gitChanged = true;
      await run(e);
    },
    repush(dir) {
      const e = entries.get(dir);
      if (!e) return;
      const hear = (out: Outcome) => {
        if (!e.closed) for (const listener of e.listeners) listener(out.scan, out.list);
        return out;
      };
      e.queue = e.queue.then(hear);
    },
    close() {
      closed = true;
      stopHearing();
      for (const e of entries.values()) end(e);
    },
  };
}
