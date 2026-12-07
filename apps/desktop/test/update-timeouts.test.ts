import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { UpdateCheck } from "@featra/client/bridge";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_TIMEOUTS, type After } from "../src/update-deadline.ts";
import { startUpdates, type Updater, type UpdateService } from "../src/updates.ts";
import { atom } from "./release-feed.ts";

/**
 * BUG-57: a check whose releases feed or download never answers ends as a failed check, and the next check starts
 * fresh. The update service is real; faked are only the platform: the feed (a local server, which can hold a request
 * without answering), electron-updater's download, and the clock.
 */

/** The local feed: whether it answers, what with, and the requests it holds unanswered. */
let feed: { answers: boolean; body: string };
let held: IncomingMessage[];
let heard: (() => void) | undefined;
let server: Server;
let repo: string;
let service: UpdateService | undefined;

beforeEach(async () => {
  feed = { answers: true, body: atom() };
  held = [];
  server = createServer((req, res) => {
    if (feed.answers) res.writeHead(200, { "content-type": "application/atom+xml" }).end(feed.body);
    else held.push(req);
    heard?.();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  repo = `http://127.0.0.1:${(server.address() as AddressInfo).port}/MPiland/featra`;
});
afterEach(async () => {
  service?.stop();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

/** Resolves when the feed next hears a request. */
const nextRequest = () => new Promise<void>((r) => (heard = r));

async function fetchText(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

/** A clock that moves only when the test says. */
function fakeClock() {
  let now = 0;
  const timers = new Set<{ at: number; fire: () => void }>();
  const after: After = (ms, fire) => {
    const timer = { at: now + ms, fire };
    timers.add(timer);
    return () => void timers.delete(timer);
  };
  const advance = (ms: number) => {
    now += ms;
    for (const t of [...timers].toSorted((a, b) => a.at - b.at)) {
      if (t.at > now) continue;
      timers.delete(t);
      t.fire();
    }
  };
  return { after, advance };
}

/** How long Chromium waits on a proxy script that never answers before it connects directly (BUG-40's measure). */
const PROXY_SCRIPT_FALLBACK_MS = 30_000;

/** The service at `current`; `read` stands in for the feed read when the test plays the platform's part itself. */
function start(current: string, updater: Updater, read: typeof fetchText = fetchText) {
  const clock = fakeClock();
  const checks: UpdateCheck[] = [];
  const log: string[] = [];
  service = startUpdates({
    current,
    repo,
    fetchText: read,
    mode: "install",
    updater,
    every: () => () => {},
    automatic: () => false,
    log: (m) => void log.push(m),
    onState: () => {},
    onCheck: (c) => void checks.push(c),
    after: clock.after,
  });
  // Its line saying automatic checks are off is STORY-90's; these tests check by hand.
  log.splice(0);
  return { service, clock, checks, log };
}

const CHECKING: UpdateCheck = { kind: "checking" };
const neverDownloads: Updater = { download: () => Promise.reject(new Error("no download")), install: () => {} };

describe("a check that doesn't hear back (BUG-57)", () => {
  it("waits 60 s for the releases feed and 60 s for a download that has stopped", () => {
    expect(UPDATE_TIMEOUTS).toEqual({ feedMs: 60_000, downloadStallMs: 60_000 });
  });

  it("outlasts a proxy script that never answers, which Chromium gives up on after about 30 s (BUG-58)", async () => {
    // The platform: the feed read waits on the proxy script, then Chromium connects directly and the feed answers.
    let fallBack: ((text: string) => void) | undefined;
    let asked: (() => void) | undefined;
    const reading = new Promise<void>((resolve) => (asked = resolve));
    const run = start("0.2.0", neverDownloads, () => {
      asked?.();
      return new Promise<string>((answer) => (fallBack = answer));
    });
    const first = run.service.check();
    await reading;
    run.clock.advance(PROXY_SCRIPT_FALLBACK_MS);
    expect(run.service.lastCheck()).toEqual(CHECKING);
    fallBack!(atom());
    await first;
    expect(run.checks).toEqual([CHECKING, { kind: "upToDate" }]);
  });

  it("fails a check whose feed never answers, drops that request, and starts the next check fresh", async () => {
    feed.answers = false;
    const run = start("0.2.0", neverDownloads);
    const asked = nextRequest();
    const first = run.service.check();
    await asked;
    const dropped = new Promise<void>((r) => held[0]!.once("close", () => r()));

    run.clock.advance(UPDATE_TIMEOUTS.feedMs - 1);
    expect(run.service.lastCheck()).toEqual(CHECKING);
    run.clock.advance(1);
    await first;
    expect(run.checks).toEqual([CHECKING, { kind: "checkFailed" }]);
    expect(run.log).toEqual([`Update check failed: ${repo}/releases.atom didn't answer in 60 s`]);
    await dropped;

    // The feed answers again: the next check asks it anew rather than following the stuck one.
    feed.answers = true;
    const again = nextRequest();
    const second = run.service.check();
    await again;
    await second;
    expect(run.checks.slice(2)).toEqual([CHECKING, { kind: "upToDate" }]);
    expect(run.log.at(-1)).toBe("Update: Featra is up to date");
  });

  it("fails a download that stops moving, cancels it, and downloads afresh at the next check", async () => {
    feed.body = atom("v0.2.1");
    const signals: AbortSignal[] = [];
    let moved: ((percent: number) => void) | undefined;
    let started: (() => void) | undefined;
    const stalls = { left: 1 };
    const updater: Updater = {
      download: (_release, _folder, progress, signal) => {
        signals.push(signal!);
        if (stalls.left-- <= 0) return Promise.resolve();
        moved = progress;
        started?.();
        return new Promise<void>((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
      },
      install: () => {},
    };
    const run = start("0.2.0", updater);
    const downloading = new Promise<void>((r) => (started = r));
    const first = run.service.check();
    await downloading;

    // Progress keeps it alive: the stall counts from the latest.
    run.clock.advance(UPDATE_TIMEOUTS.downloadStallMs - 1);
    moved!(40);
    run.clock.advance(UPDATE_TIMEOUTS.downloadStallMs - 1);
    expect(run.service.lastCheck()).toEqual({ kind: "downloading", version: "0.2.1", percent: 40 });
    run.clock.advance(1);
    await first;
    expect(run.service.lastCheck()).toEqual({ kind: "downloadFailed", version: "0.2.1" });
    expect(signals[0]!.aborted).toBe(true);
    expect(run.log.at(-1)).toBe("Update check failed: the download of Featra 0.2.1 stopped for 60 s");

    await run.service.check();
    expect(signals).toHaveLength(2);
    expect(run.service.lastCheck()).toEqual({ kind: "ready", version: "0.2.1" });
  });

  it("logs every check's outcome, a ready update found again too", async () => {
    feed.body = atom("v0.2.1");
    const run = start("0.2.0", { download: async () => {}, install: () => {} });
    await run.service.check();
    await run.service.check();
    expect(run.log).toEqual([
      "Update: downloading Featra 0.2.1",
      "Update: Featra 0.2.1 is ready",
      "Update: Featra 0.2.1 is still ready",
    ]);
  });

  it("ignores a dropped download's late progress: it neither moves the next download's percent nor keeps it alive", async () => {
    feed.body = atom("v0.2.1");
    // Every download stalls until the check gives up on it; each one's progress callback is kept.
    const progress: ((percent: number) => void)[] = [];
    let started: (() => void) | undefined;
    const updater: Updater = {
      download: (_release, _folder, onProgress, signal) => {
        progress.push(onProgress!);
        started?.();
        return new Promise<void>((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
      },
      install: () => {},
    };
    const run = start("0.2.0", updater);
    const downloadStarts = () => new Promise<void>((r) => (started = r));

    let downloading = downloadStarts();
    const first = run.service.check();
    await downloading;
    run.clock.advance(UPDATE_TIMEOUTS.downloadStallMs);
    await first;

    downloading = downloadStarts();
    const second = run.service.check();
    await downloading;
    run.clock.advance(UPDATE_TIMEOUTS.downloadStallMs - 1);
    // The first, dropped download reports progress late.
    progress[0]!(90);
    expect(run.service.lastCheck()).toEqual({ kind: "downloading", version: "0.2.1", percent: 0 });
    run.clock.advance(1);
    await second;
    expect(run.service.lastCheck()).toEqual({ kind: "downloadFailed", version: "0.2.1" });
  });
});
