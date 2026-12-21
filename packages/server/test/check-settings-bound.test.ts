/**
 * BUG-29: Project settings' checks answer even when GitHub can't be checked. A `gh` that never answers, until the test
 * lets it go, stands in for one stuck on sign-in or the network; the clock is moved by hand. Real repository, real
 * config and the real settings service.
 */
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { GITHUB_COPY } from "@featra/work-format";
import { createCheckSettings } from "../src/check-settings.ts";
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

beforeEach(async () => {
  repo = await cardRepo();
  scanner = createScanner(createRepoGit());
  bin = await mkdtemp(join(tmpdir(), "featra-gh-"));
});
afterEach(async () => {
  // The scanner keeps the project's card index open: it closes before the folder is removed.
  await scanner.close();
  await rm(bin, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  await repo.dispose();
});

it("answers at gh's time limit when GitHub detection hangs, says GitHub couldn't be checked, and loads the rest", async () => {
  repo.git(repo.main, "remote", "add", "origin", "https://github.com/acme/app.git");
  await mkdir(join(repo.main, ".github", "workflows"), { recursive: true });
  await writeFile(join(repo.main, ".github", "workflows", "ci.yml"), "name: ci\n");
  await writeFile(join(repo.main, ".featra", "config.yaml"), 'version: 1\ncheckCommand: "pnpm test"\nuat: true\n');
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
  try {
    const loading = settings.load(repo.main);
    // The limit starts with the load: no real time passes, and `gh` is still waiting.
    clock.advance(GH_TIMEOUT_MS);
    expect(await loading).toMatchObject({
      where: "local",
      chosen: false,
      reason: GITHUB_COPY.unchecked,
      github: { usable: false, missing: GITHUB_COPY.unchecked },
      command: "pnpm test",
      uat: true,
      error: null,
    });
    expect(GITHUB_COPY.unchecked).toBe("Couldn't check GitHub. Open this page again to retry.");
  } finally {
    // Let `gh` go, and wait for the detection it held, so nothing still runs in the folder that is removed.
    await gh.release();
    await Promise.all([settings.github(repo.main), settings.githubUse(repo.main)]);
  }
});
