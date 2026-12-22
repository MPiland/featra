import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type * as FsPromises from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * BUG-38: a spec removes its profile in `finally`, before the evidence fixture closes the app a failed step left
 * running. Only the platform is faked: Playwright's Electron app, and Windows, which refuses to delete a file a
 * running process holds (Node's `rm` then retries until the test times out). The harness's real temporary folders,
 * evidence and fixture teardown run against them.
 */
const running = new Set<string>();
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>();
  return {
    ...fs,
    rm: async (path: string, options: Parameters<typeof fs.rm>[1]) => {
      const held = [...running].some((dir) => !relative(dir, path).startsWith(".."));
      if (held) throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${path}'`), { code: "EBUSY" });
      return fs.rm(path, options);
    },
  };
});

let out = "";
vi.mock("@playwright/test", () => ({
  test: {
    info: () => ({
      status: "failed",
      expectedStatus: "passed",
      annotations: [],
      outputDir: out,
      outputPath: (p: string) => join(out, p),
    }),
  },
}));

const { closeLeftRunning, traceUntilClosed } = await import("../e2e/evidence.ts");
const { closeAppsThenRemoveDirs, tempDir, tempUserData } = await import("../e2e/temp-dirs.ts");

type App = Parameters<typeof traceUntilClosed>[0];

/** The main log the test's one launch kept in its output, as `electron-<n>-logs/main.log`. */
async function keptLog(): Promise<string> {
  const folder = (await readdir(out)).find((name) => /^electron-\d+-logs$/.test(name));
  return readFile(join(out, folder ?? "no electron-<n>-logs", "main.log"), "utf8");
}

/**
 * An app running on `profile`; on Windows (`holds`) the OS keeps its files until it is closed or ended. One that
 * `hangs` never finishes closing, so teardown ends it.
 */
async function launched(profile: string, { holds = true, hangs = false } = {}) {
  if (holds) running.add(profile);
  const proc = Object.assign(new EventEmitter(), {
    exitCode: null as number | null,
    signalCode: null as string | null,
    kill() {
      running.delete(profile);
      proc.signalCode = "SIGKILL";
    },
  });
  const app = Object.assign(new EventEmitter(), {
    context: () => ({ tracing: { start: async () => {}, stop: async () => {} } }),
    windows: () => [],
    evaluate: async () => "",
    process: () => proc,
    close: () =>
      hangs
        ? new Promise<void>(() => {})
        : Promise.resolve().then(() => {
            running.delete(profile);
            proc.exitCode = 0;
            app.emit("close");
          }),
  });
  await traceUntilClosed(app as unknown as App, profile);
}

const realTimeout = globalThis.setTimeout;
/**
 * How `work` settled, with the clock faked (the platform): a hung close is given 20 s (BUG-84) before it is ended.
 * The clock is moved on half a second at a time, letting real file work finish in between.
 */
async function settled(work: Promise<void>): Promise<unknown> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const result: { error?: unknown; done: boolean } = { done: false };
  work.then(
    () => Object.assign(result, { done: true }),
    (error: unknown) => Object.assign(result, { done: true, error }),
  );
  for (let ticks = 0; ticks < 200 && !result.done; ticks++) {
    await vi.advanceTimersByTimeAsync(500);
    await new Promise((resolve) => realTimeout(resolve, 5));
  }
  vi.useRealTimers();
  if (!result.done) throw new Error("teardown didn't settle within 100 s of the faked clock");
  return result.error;
}

const HUNG = /^The app didn't close within 15 s, so it was ended: its process was still running/;

beforeEach(async () => {
  vi.stubEnv("FEATRA_E2E_LOG_DIR", "");
  out = await mkdtemp(join(tmpdir(), "featra-bug38-out-"));
});
// A test that failed before its teardown leaves its app open: closed here, so the next test keeps only its own log.
afterEach(async () => {
  vi.useRealTimers();
  running.clear();
  await closeAppsThenRemoveDirs().catch(() => {});
  await rm(out, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("a spec's profile while its app runs (BUG-38)", () => {
  it("a failed step reports its own error, the app's log is kept, and the profile goes once the app has closed", async () => {
    const profile = await tempUserData();
    await mkdir(join(profile.dir, "logs"));
    await writeFile(join(profile.dir, "logs", "main.log"), "settings saved\n");
    await launched(profile.dir);
    const step = new Error("ENOENT: no such file or directory, open 'settings.json'");

    // As settings.spec.ts: the app is closed at the end of `try`, so a failed step leaves it running.
    const spec = async () => {
      try {
        throw step;
      } finally {
        await profile.dispose();
      }
    };
    await expect(spec()).rejects.toBe(step);
    expect(existsSync(join(profile.dir, "logs", "main.log"))).toBe(true);

    await closeAppsThenRemoveDirs();
    expect(await keptLog()).toBe("settings saved\n");
    expect(existsSync(profile.dir)).toBe(false);
  });

  it("keeps the log where the OS would delete a running app's files (macOS, Linux)", async () => {
    const profile = await tempUserData();
    await mkdir(join(profile.dir, "logs"));
    await writeFile(join(profile.dir, "logs", "main.log"), "settings saved\n");
    await launched(profile.dir, { holds: false });

    await profile.dispose();
    await closeAppsThenRemoveDirs();
    expect(await keptLog()).toBe("settings saved\n");
    expect(existsSync(profile.dir)).toBe(false);
  });

  it("removes a profile at once when no app is open", async () => {
    const profile = await tempUserData();
    await profile.dispose();
    expect(existsSync(profile.dir)).toBe(false);
  });
});

describe("a teardown that fails (BUG-38)", () => {
  it("still removes the folders once an app that won't close has been ended, and says the app hung", async () => {
    const profile = await tempUserData();
    await launched(profile.dir, { hangs: true });
    await profile.dispose();

    const error = await settled(closeAppsThenRemoveDirs());
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(HUNG);
    expect(existsSync(profile.dir)).toBe(false);
  });

  it("reports a hung app and a folder that couldn't be removed, each in its message", async () => {
    const profile = await tempUserData();
    const stub = await tempDir("featra-stub-");
    running.add(stub.dir); // Held by a process the app started, which outlives it.
    await launched(profile.dir, { hangs: true });
    await stub.dispose();

    const error = await settled(closeAppsThenRemoveDirs());
    expect(error).toBeInstanceOf(AggregateError);
    const [first, second] = (error as Error).message.split("\n").slice(1);
    expect(first).toMatch(/^1\. The app didn't close within 15 s/);
    expect(second).toBe(`2. EBUSY: resource busy or locked, rmdir '${stub.dir}'`);
    running.delete(stub.dir);
    await rm(stub.dir, { recursive: true, force: true });
  });

  it("reports each app the test left running that won't close, in its message", async () => {
    await launched("", { holds: false, hangs: true });
    await launched("", { holds: false, hangs: true });

    const error = await settled(closeLeftRunning());
    expect(error).toBeInstanceOf(AggregateError);
    const lines = (error as Error).message.split("\n");
    expect(lines[0]).toBe("Apps the test left running didn't close:");
    expect(lines[1]).toMatch(/^1\. The app didn't close within 15 s/);
    expect(lines[2]).toMatch(/^2\. The app didn't close within 15 s/);
  });
});
