import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Playwright is the platform here: only what the evidence fixture asks of the running test.
let out = "";
vi.mock("@playwright/test", () => ({
  test: {
    info: () => ({
      status: "passed",
      expectedStatus: "passed",
      annotations: [],
      outputDir: out,
      outputPath: (p: string) => join(out, p),
    }),
  },
}));

const { git, project } = await import("../e2e/draft-project.ts");
const { traceUntilClosed } = await import("../e2e/evidence.ts");
const { disposeWorktree, removeWorktree } = await import("../e2e/side-worktree.ts");
const { closeAppsThenRemoveDirs, tempDir } = await import("../e2e/temp-dirs.ts");

/**
 * BUG-87: a test's side worktree is removed even when something holds its folder for a moment. The real helper and real
 * git. On Windows a real process has the folder as its working folder, which Windows refuses to delete; elsewhere a
 * folder can always go, so the refusal comes from its parent being read-only, which git reports in the same words.
 */
const CARD = join(".featra", "cards", "FEAT-1-first.md");

let repo: Awaited<ReturnType<typeof project>>;
let beside: Awaited<ReturnType<typeof tempDir>>;
let side: string;
let releases: (() => Promise<void>)[];

/** Keeps `folder` from being deleted, until the returned release. */
async function hold(folder: string): Promise<() => Promise<void>> {
  const letGo = process.platform === "win32" ? await holdByProcess(folder) : await holdByParent(folder);
  // Once: `afterEach` releases every hold, and by then git may have removed the parent folder too.
  let released: Promise<void> | null = null;
  const release = () => (released ??= letGo());
  releases.push(release);
  return release;
}

async function holdByProcess(folder: string) {
  const child = spawn(process.execPath, ["-e", "process.stdin.resume(); console.log('up')"], {
    cwd: folder,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  await new Promise((resolve) => child.stdout.once("data", resolve));
  return () => {
    child.stdin.end();
    return exited;
  };
}

async function holdByParent(folder: string) {
  const parent = dirname(folder);
  await chmod(parent, 0o555);
  return () => chmod(parent, 0o755);
}

/** An open app that holds `folder` until it is closed. */
async function openAppHolding(folder: string) {
  const release = await hold(folder);
  const proc = Object.assign(new EventEmitter(), { exitCode: null as number | null, signalCode: null, kill() {} });
  const app = Object.assign(new EventEmitter(), {
    context: () => ({ tracing: { start: async () => {}, stop: async () => {} } }),
    windows: () => [],
    evaluate: async () => "",
    process: () => proc,
    close: async () => {
      await release();
      proc.exitCode = 0;
      app.emit("close");
    },
  });
  await traceUntilClosed(app as unknown as Parameters<typeof traceUntilClosed>[0], beside.dir);
}

/**
 * For a test that needs `hold` to hold. It can't run as root outside Windows: a read-only parent folder doesn't stop
 * root from deleting what is in it, so nothing would be refused.
 */
const NEEDS_HOLD = { skip: process.getuid?.() === 0 };

const listed = () => git(repo.dir, "worktree", "list").split("\n").length;

beforeEach(async () => {
  releases = [];
  repo = await project();
  beside = await tempDir("featra-bug87-");
  side = join(beside.dir, "side");
  out = join(beside.dir, "out");
  vi.stubEnv("FEATRA_E2E_LOG_DIR", "");
  git(repo.dir, "worktree", "add", "-q", "-b", "side", side);
});
afterEach(async () => {
  for (const release of releases) await release();
  await beside.dispose();
  await repo.dispose();
  vi.unstubAllEnvs();
});

describe("a test's side worktree (BUG-87)", () => {
  it("goes once the process that held its folder has let go", NEEDS_HOLD, async () => {
    const release = await hold(side);
    // Git runs, and is refused, before this returns.
    const removed = removeWorktree(repo.dir, side);
    expect(existsSync(side)).toBe(true);
    await release();
    await removed;
    expect(existsSync(side)).toBe(false);
    expect(listed()).toBe(1);
    // Nothing is left in the way of the next worktree at the same place, as a second commit in the same test makes.
    git(repo.dir, "worktree", "add", "-q", side, "side");
  });

  it("goes, registration and all, when the registration is what was held", NEEDS_HOLD, async () => {
    const admin = git(side, "rev-parse", "--absolute-git-dir");
    const release = await hold(admin);
    const removed = removeWorktree(repo.dir, side);
    expect(existsSync(admin)).toBe(true);
    await release();
    await removed;
    expect(existsSync(side)).toBe(false);
    expect(existsSync(admin)).toBe(false);
    expect(listed()).toBe(1);
  });

  it("goes once let go when both its folder and its registration were held", NEEDS_HOLD, async () => {
    const admin = git(side, "rev-parse", "--absolute-git-dir");
    const holds = [await hold(side), await hold(admin)];
    const removed = removeWorktree(repo.dir, side);
    // Git emptied both, and both are still there: that isn't a removal it refused before deleting anything.
    expect([existsSync(side), existsSync(admin), existsSync(join(side, CARD))]).toEqual([true, true, false]);
    for (const release of holds) await release();
    await removed;
    expect([existsSync(side), existsSync(admin)]).toEqual([false, false]);
    expect(listed()).toBe(1);
  });

  it("fails with git's reason when the folder stays held", NEEDS_HOLD, async () => {
    await hold(side);
    await expect(removeWorktree(repo.dir, side)).rejects.toThrow(/failed to delete '.*side': Permission denied/);
    expect(existsSync(side)).toBe(true);
  });

  it("is left as it was, with git's reason, when it has changes nobody committed and isn't forced", async () => {
    await writeFile(join(side, CARD), "edited\n");
    await expect(removeWorktree(repo.dir, side, { force: false })).rejects.toThrow(
      /contains modified or untracked files/,
    );
    expect(await readFile(join(side, CARD), "utf8")).toBe("edited\n");
    expect(listed()).toBe(2);
    await removeWorktree(repo.dir, side);
    expect(existsSync(side)).toBe(false);
  });

  it("leaves a teardown's refusal for the fixture to report", NEEDS_HOLD, async () => {
    await hold(side);
    // Doesn't throw in the spec's `finally`, where it would replace the step's error and skip the other removals.
    await disposeWorktree(repo.dir, side);
    await expect(closeAppsThenRemoveDirs()).rejects.toThrow(/failed to delete '.*side': Permission denied/);
    // Said once: the next test's teardown starts clean.
    await closeAppsThenRemoveDirs();
  });

  it("waits, in teardown, for the app a failed step left open", NEEDS_HOLD, async () => {
    await openAppHolding(side);
    await disposeWorktree(repo.dir, side);
    expect(existsSync(join(side, CARD))).toBe(true);
    await closeAppsThenRemoveDirs();
    expect(existsSync(side)).toBe(false);
  });
});
