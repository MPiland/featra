/**
 * Where a project's bug checks run in CI, its bugs are read again on the project's PR interval, and on focus (STORY-100,
 * ADR 0068): only while it has a bug in review (or a Done one still read from CI) and its checks may run in CI.
 */
import type { ProjectConfig } from "@featra/work-format";
import type { Reviewed } from "./check-requests.ts";
import type { Timers } from "./inbox.ts";
import { createPrPoller } from "./pr-poller.ts";

export interface BugPollingDeps {
  timers: Timers;
  log: (message: string) => void;
  /** What the interval timers are named. */
  what: string;
  inCi: (dir: string, config: ProjectConfig) => Promise<boolean>;
  request: (dir: string, id: string) => Promise<unknown>;
  isClosed: () => boolean;
}

export function createBugPolling({ timers, log, what, inCi, request, isClosed }: BugPollingDeps) {
  /** Each project as its watch last saw it: its config and its bugs in review. */
  const latest = new Map<string, { config: ProjectConfig; bugs: Reviewed[] }>();
  const poller = createPrPoller({
    timers,
    minutes: (dir) => latest.get(dir)?.config.prRefreshMinutes ?? 2,
    log,
    what,
    refresh: async (dir) => {
      const seen = latest.get(dir);
      if (!seen || !(await inCi(dir, seen.config))) return;
      await Promise.all(seen.bugs.flatMap((b) => (b.unread ? [] : [request(dir, b.id)])));
    },
  });

  /** The projects read on the interval. */
  const polling = new Map<string, () => void>();
  const follow = (dir: string) => {
    const seen = latest.get(dir);
    const wanted = !!seen && seen.bugs.length > 0 && seen.config.checksWhere !== "local";
    if (wanted && !polling.has(dir) && !isClosed()) polling.set(dir, poller.start(dir));
    if (!wanted && polling.has(dir)) {
      polling.get(dir)?.();
      polling.delete(dir);
    }
  };

  return {
    /** Project `dir` as its watch saw it now (undefined: closed); the interval starts or stops to match. */
    saw(dir: string, seen?: { config: ProjectConfig; bugs: Reviewed[] }) {
      if (seen) latest.set(dir, seen);
      else latest.delete(dir);
      // Outside the scan's listeners: starting reads at once.
      if (seen) queueMicrotask(() => follow(dir));
      else follow(dir);
    },
    focus: () => poller.focus(),
    idle: () => poller.idle(),
    close: () => poller.close(),
  };
}
