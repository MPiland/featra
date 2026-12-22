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

const { traceUntilClosed } = await import("../e2e/evidence.ts");
const { closeAppsThenRemoveDirs, tempUserData } = await import("../e2e/temp-dirs.ts");

type App = Parameters<typeof traceUntilClosed>[0];

/** The main log the test's one launch kept in its output, as `electron-<n>-logs/main.log`. */
async function keptLog(): Promise<string> {
  const folder = (await readdir(out)).find((name) => /^electron-\d+-logs$/.test(name));
  return readFile(join(out, folder ?? "no electron-<n>-logs", "main.log"), "utf8");
}

/** An app running on `profile`; on Windows (`holds`) the OS keeps its files until it is closed. */
async function launched(profile: string, holds = true) {
  if (holds) running.add(profile);
  const proc = Object.assign(new EventEmitter(), { exitCode: null as number | null, signalCode: null, kill() {} });
  const app = Object.assign(new EventEmitter(), {
    context: () => ({ tracing: { start: async () => {}, stop: async () => {} } }),
    windows: () => [],
    evaluate: async () => "",
    process: () => proc,
    close: async () => {
      running.delete(profile);
      proc.exitCode = 0;
      app.emit("close");
    },
  });
  await traceUntilClosed(app as unknown as App, profile);
}

beforeEach(async () => {
  vi.stubEnv("FEATRA_E2E_LOG_DIR", "");
  out = await mkdtemp(join(tmpdir(), "featra-bug38-out-"));
});
// A test that failed before its teardown leaves its app open: closed here, so the next test keeps only its own log.
afterEach(async () => {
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
    await launched(profile.dir, false);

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
