import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { UpdateCheck, UpdateState } from "@featra/client/bridge";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startUpdates, type UpdateService } from "../src/updates.ts";
import { atom } from "./release-feed.ts";

/**
 * STORY-92: where Featra only says a newer release is out (macOS, until it is signed), the update service makes the
 * same checks with the same maturity rule, schedule and setting, and downloads and installs nothing. The service is
 * real; faked are only the platform: the feed (a local server), electron-updater, and the schedule's timer.
 */
let feed: { status: number; body: string };
let asked: string[];
let server: Server;
let repo: string;
let service: UpdateService | undefined;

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

async function fetchText(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

/** The service at `current`, saying releases are out; what it asks of electron-updater is kept. */
function notifying(current: string, automatic = true) {
  const states: UpdateState[] = [];
  const checks: UpdateCheck[] = [];
  const log: string[] = [];
  const updater: string[] = [];
  const schedule: (() => void)[] = [];
  service = startUpdates({
    current,
    repo,
    fetchText,
    mode: "notify",
    updater: {
      download: async (_release, folder) => void updater.push(`download ${folder}`),
      install: () => void updater.push("install"),
    },
    every: (_ms, check) => {
      schedule.push(check);
      return () => void schedule.splice(0);
    },
    automatic: () => automatic,
    log: (m) => void log.push(m),
    onState: (s) => void states.push(s),
    onCheck: (c) => void checks.push(c),
  });
  const tick = () => {
    for (const check of schedule) check();
    return service!.check();
  };
  return { service, states, checks, log, updater, tick };
}

const PAGE = "https://github.com/MPiland/featra/releases/tag/v0.2.1";
const OUT = { kind: "available", version: "0.2.1", page: PAGE } as const;

describe("a newer release on macOS: Featra says it is out (STORY-92)", () => {
  it("says the newest release it is offered is out, with that release's page, downloading nothing", async () => {
    feed.body = atom("v0.3.0-alpha.1", "v0.2.1", "v0.2.0");
    const run = notifying("0.2.0");
    await run.service.check();
    expect(asked).toEqual(["/MPiland/featra/releases.atom"]);
    expect(run.service.state()).toEqual(OUT);
    expect(run.states).toEqual([OUT]);
    expect(run.checks).toEqual([{ kind: "checking" }, OUT]);
    expect(run.log).toEqual(["Update: Featra 0.2.1 is out"]);
    expect(run.updater).toEqual([]);
  });

  it("never installs: there is nothing ready to install", async () => {
    feed.body = atom("v0.2.1");
    const run = notifying("0.2.0");
    await run.service.check();
    run.service.install();
    expect(run.updater).toEqual([]);
  });

  it("keeps to the maturity rule: a stable install isn't told of a newer pre-release", async () => {
    feed.body = atom("v0.3.0-rc.1", "v0.3.0-beta.1", "v0.2.0");
    const run = notifying("0.2.0");
    await run.service.check();
    expect(run.service.state()).toEqual({ kind: "none" });
    expect(run.states).toEqual([]);
    expect(run.checks).toEqual([{ kind: "checking" }, { kind: "upToDate" }]);
    expect(run.log).toEqual(["Update: Featra is up to date"]);
  });

  it("checks again on the schedule, telling the window only when the release changes", async () => {
    feed.body = atom("v0.2.1");
    const run = notifying("0.2.0");
    await run.service.check();
    await run.tick();
    expect(asked).toHaveLength(2);
    expect(run.states).toEqual([OUT]);
    expect(run.checks.at(-1)).toEqual(OUT);

    feed.body = atom("v0.2.2", "v0.2.1");
    await run.tick();
    const newer = { kind: "available", version: "0.2.2", page: PAGE.replace("v0.2.1", "v0.2.2") };
    expect(run.states).toEqual([OUT, newer]);
    expect(run.updater).toEqual([]);
  });

  it("drops the notice when the feed no longer offers that release", async () => {
    feed.body = atom("v0.2.1");
    const run = notifying("0.2.0");
    await run.service.check();
    feed.body = atom("v0.2.0");
    await run.tick();
    expect(run.service.state()).toEqual({ kind: "none" });
    expect(run.states).toEqual([OUT, { kind: "none" }]);
    expect(run.checks.at(-1)).toEqual({ kind: "upToDate" });
  });

  it("with automatic checks off, checks only when asked", async () => {
    feed.body = atom("v0.2.1");
    const run = notifying("0.2.0", false);
    await run.tick();
    expect(asked).toHaveLength(1);
    expect(run.checks).toEqual([{ kind: "checking" }, OUT]);
  });

  it("says a failed check failed, as elsewhere", async () => {
    feed = { status: 503, body: "busy" };
    const run = notifying("0.2.0");
    await run.service.check();
    expect(run.checks).toEqual([{ kind: "checking" }, { kind: "checkFailed" }]);
    expect(run.log).toEqual([`Update check failed: ${repo}/releases.atom answered 503`]);
  });

  it("keeps the notice when a later check fails", async () => {
    feed.body = atom("v0.2.1");
    const run = notifying("0.2.0");
    await run.service.check();
    feed = { status: 503, body: "busy" };
    await run.tick();
    expect(run.service.state()).toEqual(OUT);
    expect(run.states).toEqual([OUT]);
    expect(run.checks.at(-1)).toEqual({ kind: "checkFailed" });
  });
});
