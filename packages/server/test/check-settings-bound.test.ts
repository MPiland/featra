/**
 * BUG-29: Project settings' checks answer even when GitHub can't be checked. A `gh` that never answers, until the test
 * lets it go, stands in for one stuck on sign-in or the network; the clock is moved by hand. Real repository, real
 * config and the real settings service.
 */
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GITHUB_COPY } from "@featra/work-format";
import { bounded, createCheckSettings, type CheckSettings } from "../src/check-settings.ts";
import { GH_TIMEOUT_MS } from "../src/gh-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS } from "./fake-gh.ts";
import { manualClock } from "./manual-clock.ts";

const win = process.platform === "win32";
let scanner: ReturnType<typeof createScanner>;
let repo: CardRepo;
let bin: string;

/**
 * A `gh` that waits, answering nothing, until `go` is written next to it; then it fails. It also ends when its folder
 * is removed, so a test that fails before letting it go leaves no process behind.
 */
async function hungGh() {
  const go = join(bin, "go");
  const ended = `existsSync(${JSON.stringify(go)}) || !existsSync(${JSON.stringify(bin)})`;
  await writeFile(
    join(bin, "hang.cjs"),
    `const { existsSync } = require("node:fs");\n` +
      `const t = setInterval(() => { if (${ended}) { clearInterval(t); process.exit(1); } }, 20);\n`,
  );
  const node = JSON.stringify(process.execPath);
  if (win) {
    await writeFile(join(bin, "gh.cmd"), `@${node} "%~dp0hang.cjs" %*\r\n`);
    return { command: join(bin, "gh.cmd"), release: () => writeFile(go, "") };
  }
  await writeFile(join(bin, "gh"), `#!/bin/sh\nexec ${node} "$(dirname "$0")/hang.cjs" "$@"\n`);
  await chmod(join(bin, "gh"), 0o755);
  return { command: join(bin, "gh"), release: () => writeFile(go, "") };
}

/** The world of these tests: the project on GitHub with workflows, its config, and a `gh` that hangs until let go. */
let world: { settings: CheckSettings; clock: ReturnType<typeof manualClock>; release: () => Promise<void> } | null;

async function onHungGithub(config: string) {
  repo.git(repo.main, "remote", "add", "origin", "https://github.com/acme/app.git");
  await mkdir(join(repo.main, ".github", "workflows"), { recursive: true });
  await writeFile(join(repo.main, ".github", "workflows", "ci.yml"), "name: ci\n");
  await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\n${config}`);
  const gh = await hungGh();
  const clock = manualClock();
  const settings = createCheckSettings({
    scan: scanner.scan,
    now: clock.now,
    timers: clock.timers,
    ghCommand: gh.command,
    // `gh` itself is never ended (BUG-28's limit for fakes): only the load's own limit, the product's, is moved by hand.
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    detectTimeoutMs: GH_TIMEOUT_MS,
  });
  world = { settings, clock, release: gh.release };
  return world;
}

/** A load that waits for the hung detection to pass the limit: no real time passes, and `gh` is still waiting. */
async function loadPastTheLimit({ settings, clock }: NonNullable<typeof world>) {
  const loading = settings.load(repo.main);
  clock.advance(GH_TIMEOUT_MS);
  return loading;
}

beforeEach(async () => {
  world = null;
  repo = await cardRepo();
  scanner = createScanner(createRepoGit());
  bin = await mkdtemp(join(tmpdir(), "featra-gh-"));
});
afterEach(async () => {
  if (world) {
    // Let `gh` go, and wait for the detection it held, so nothing still runs in the folder that is removed.
    await world.release();
    await Promise.all([world.settings.github(repo.main), world.settings.githubUse(repo.main)]);
  }
  // The scanner keeps the project's card index open: it closes before the folder is removed.
  await scanner.close();
  await rm(bin, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  await repo.dispose();
});

describe("a hung GitHub detection", () => {
  it("answers at gh's time limit, says GitHub couldn't be checked, shows no default, and loads the rest", async () => {
    const w = await onHungGithub('checkCommand: "pnpm test"\nuat: true\n');
    expect(await loadPastTheLimit(w)).toMatchObject({
      where: null,
      chosen: false,
      reason: GITHUB_COPY.unchecked,
      github: { usable: false, missing: GITHUB_COPY.unchecked },
      command: "pnpm test",
      uat: true,
      error: null,
    });
    expect(GITHUB_COPY.unchecked).toBe("Couldn't check GitHub. Open this page again to retry.");
  });

  it("keeps and shows where the user chose, CI or this computer", async () => {
    const w = await onHungGithub("checksWhere: ci\n");
    expect(await loadPastTheLimit(w)).toMatchObject({ where: "ci", chosen: true, reason: "" });
    await writeFile(join(repo.main, ".featra", "config.yaml"), "version: 1\nchecksWhere: local\n");
    // The detection is still late, so this load doesn't wait for it again.
    expect(await w.settings.load(repo.main)).toMatchObject({ where: "local", chosen: true, reason: "" });
  });

  it("a save, and the loads after it, answer at once: the limit isn't waited for again", async () => {
    const w = await onHungGithub("uat: false\n");
    await loadPastTheLimit(w);
    // No clock moves from here on: each answer comes without waiting on the hung detection.
    expect(await w.settings.set(repo.main, { uat: true })).toMatchObject({
      uat: true,
      where: null,
      reason: GITHUB_COPY.unchecked,
      github: { usable: false, missing: GITHUB_COPY.unchecked },
      error: null,
    });
    expect(await w.settings.set(repo.main, { where: "local" })).toMatchObject({ where: "local", chosen: true });
    expect(await w.settings.load(repo.main)).toMatchObject({ uat: true, where: "local" });
    expect(w.clock.timersSet()).toBe(0);
  });
});

describe("bounded (the wait for detection)", () => {
  it("answers null at once when the work fails, and leaves no timer", async () => {
    const clock = manualClock();
    let late = false;
    const failed = bounded(Promise.reject(new Error("git couldn't run")), GH_TIMEOUT_MS, clock.timers, () => {
      late = true;
    });
    expect(await failed).toBeNull();
    expect(clock.timersSet()).toBe(0);
    expect(late).toBe(false);
  });

  it("answers the work's value when it comes in time, and null with `late` once the limit passes", async () => {
    const clock = manualClock();
    expect(await bounded(Promise.resolve("found"), GH_TIMEOUT_MS, clock.timers)).toBe("found");
    let late = false;
    const hung = bounded(new Promise<string>(() => {}), GH_TIMEOUT_MS, clock.timers, () => {
      late = true;
    });
    clock.advance(GH_TIMEOUT_MS - 1);
    expect(late).toBe(false);
    clock.advance(1);
    expect(await hung).toBeNull();
    expect(late).toBe(true);
  });
});
