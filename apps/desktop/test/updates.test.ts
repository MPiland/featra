import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { UpdateState } from "@featra/client/bridge";
import type { Release } from "@featra/work-format/updates";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHECK_EVERY_MS, startUpdates, type UpdateService } from "../src/updates.ts";

/**
 * STORY-89: the update service with the real maturity rule and the real feed parsing. Faked are only the platform: the
 * feed (GitHub's releases.atom, served by a local server), the download and install (electron-updater), and the clock.
 */
const entry = (tag: string) =>
  `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>` +
  `<link rel="alternate" type="text/html" href="https://github.com/MPiland/featra/releases/tag/${tag}"/></entry>`;
const atom = (...tags: string[]) => `<?xml version="1.0"?><feed>${tags.map(entry).join("")}</feed>`;

/** The local feed: what it answers next, and the paths asked for. */
let feed: { status: number; body: string };
let asked: string[];
let server: Server;
let repo: string;

beforeEach(async () => {
  feed = { status: 200, body: atom() };
  asked = [];
  server = createServer((req, res) => {
    asked.push(req.url ?? "");
    res.writeHead(feed.status, { "content-type": "application/atom+xml" }).end(feed.body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  repo = `http://127.0.0.1:${(server.address() as AddressInfo).port}/MPiland/featra`;
});
afterEach(async () => {
  service?.stop();
  await new Promise((r) => server.close(r));
});

async function fetchText(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

let service: UpdateService | undefined;

/** Starts the service at `current` with a fake updater and clock; `tick` is the next scheduled check. */
function start(current: string, failDownloads = 0) {
  const downloads: { release: Release; folder: string }[] = [];
  const states: UpdateState[] = [];
  const log: string[] = [];
  let installs = 0;
  let failures = failDownloads;
  const schedule: { ms: number; check: () => void }[] = [];
  service = startUpdates({
    current,
    repo,
    fetchText,
    updater: {
      download: async (release, folder) => {
        if (failures-- > 0) throw new Error("connection reset");
        downloads.push({ release, folder });
      },
      install: () => void (installs += 1),
    },
    every: (ms, check) => {
      schedule.push({ ms, check });
      return () => void schedule.splice(0);
    },
    log: (m) => void log.push(m),
    onState: (s) => void states.push(s),
  });
  const tick = () => {
    for (const s of schedule) s.check();
    return service!.check();
  };
  /** The next `n` downloads fail. */
  const failNext = (n: number) => void (failures = n);
  return { service, downloads, states, log, schedule, tick, failNext, installs: () => installs };
}

describe("an installed Featra checking for updates (STORY-89)", () => {
  it("checks at startup and then every few hours", async () => {
    const run = start("0.2.0");
    await run.service.check();
    expect(asked).toEqual(["/MPiland/featra/releases.atom"]);
    expect(run.schedule.map((s) => s.ms)).toEqual([CHECK_EVERY_MS]);
    expect(CHECK_EVERY_MS).toBe(4 * 60 * 60 * 1000);
    await run.tick();
    expect(asked).toHaveLength(2);
  });

  it("downloads the newest release it is offered, from that release's folder, then says it is ready", async () => {
    feed.body = atom("v0.3.0-alpha.1", "v0.2.2", "v0.2.1", "v0.1.0");
    const run = start("0.2.0");
    await run.service.check();
    expect(run.downloads).toEqual([
      { release: { tag: "v0.2.2", version: "0.2.2" }, folder: `${repo}/releases/download/v0.2.2/` },
    ]);
    expect(run.service.state()).toEqual({ kind: "ready", version: "0.2.2" });
    expect(run.states).toEqual([{ kind: "ready", version: "0.2.2" }]);
    expect(run.log).toEqual(["Update: downloading Featra 0.2.2", "Update: Featra 0.2.2 is ready"]);
  });

  it("offers only the same maturity or higher, and never an older version", async () => {
    feed.body = atom("v0.3.0-rc.1", "v0.3.0-beta.1", "v0.2.0-rc.3", "v0.1.9");
    const stable = start("0.2.0");
    await stable.service.check();
    expect(stable.downloads).toEqual([]);
    expect(stable.service.state()).toEqual({ kind: "none" });
    stable.service.stop();

    const beta = start("0.2.0-beta.2");
    await beta.service.check();
    expect(beta.downloads.map((d) => d.release.version)).toEqual(["0.3.0-rc.1"]);
  });

  it("never restarts on its own: only install, once an update is ready, does", async () => {
    const run = start("0.2.0");
    run.service.install();
    expect(run.installs()).toBe(0);
    feed.body = atom("v0.2.1");
    await run.tick();
    await run.tick();
    expect(run.installs()).toBe(0);
    run.service.install();
    expect(run.installs()).toBe(1);
    expect(run.log.at(-1)).toBe("Update: restarting to install Featra 0.2.1");
  });

  it("logs a failed check and tries again at the next one, with no state for the window", async () => {
    feed = { status: 503, body: "busy" };
    const run = start("0.2.0");
    await run.service.check();
    expect(run.log).toEqual([`Update check failed: ${repo}/releases.atom answered 503`]);
    expect(run.states).toEqual([]);
    feed = { status: 200, body: atom("v0.2.1") };
    await run.tick();
    expect(run.service.state()).toEqual({ kind: "ready", version: "0.2.1" });
  });

  it("logs a failed download and downloads again at the next check", async () => {
    feed.body = atom("v0.2.1");
    const run = start("0.2.0", 1);
    await run.service.check();
    expect(run.log).toEqual(["Update: downloading Featra 0.2.1", "Update check failed: connection reset"]);
    expect(run.service.state()).toEqual({ kind: "none" });
    await run.tick();
    expect(run.downloads.map((d) => d.release.version)).toEqual(["0.2.1"]);
    expect(run.service.state()).toEqual({ kind: "ready", version: "0.2.1" });
  });

  it("doesn't download a ready update again, but does a newer release that comes after it", async () => {
    feed.body = atom("v0.2.1");
    const run = start("0.2.0");
    await run.service.check();
    await run.tick();
    expect(run.downloads).toHaveLength(1);
    feed.body = atom("v0.2.2", "v0.2.1");
    await run.tick();
    expect(run.downloads.map((d) => d.release.version)).toEqual(["0.2.1", "0.2.2"]);
    expect(run.states.at(-1)).toEqual({ kind: "ready", version: "0.2.2" });
  });

  it("makes one check at a time: a check while one runs waits for it", async () => {
    feed.body = atom("v0.2.1");
    const run = start("0.2.0");
    await Promise.all([run.service.check(), run.service.check()]);
    expect(asked).toHaveLength(1);
    expect(run.downloads).toHaveLength(1);
  });

  it("drops a ready update whose newer download failed, as electron-updater deletes the installer it had (review of PR #121)", async () => {
    feed.body = atom("v0.2.1");
    const run = start("0.2.0");
    await run.service.check();
    expect(run.service.state()).toEqual({ kind: "ready", version: "0.2.1" });
    feed.body = atom("v0.2.2", "v0.2.1");
    run.failNext(1);
    await run.tick();
    // A failed download clears electron-updater's downloaded file, so Restart to update would have nothing to install.
    expect(run.service.state()).not.toEqual({ kind: "ready", version: "0.2.1" });
    expect(run.service.state()).toEqual({ kind: "none" });
    expect(run.states.at(-1)).toEqual({ kind: "none" });
    run.service.install();
    expect(run.installs()).toBe(0);
    // The next check downloads the newest again, and the button comes back.
    await run.tick();
    expect(run.service.state()).toEqual({ kind: "ready", version: "0.2.2" });
  });
});
