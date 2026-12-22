import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { REPO, run } from "../../../tooling/test/run.ts";
import { expect, test } from "./fixtures.ts";
import { keptIn } from "./stuck-step-reporter.ts";

/**
 * BUG-30, end to end: an e2e test that times out on a locator the app never shows, run by Playwright with the suite's
 * fixtures and reporters (`stuck-app/`), prints the step and the locator it waited on, and the screenshot and trace it
 * kept, and both files are there. BUG-38: one that fails a step and removes its profile while its app is open reports
 * that step's error, not a timeout, and keeps the app's log.
 */

/** The outer run's own settings, which would steer the nested run: its worker, its loader, its colours. */
const OUTER = /^(?:TEST_|PW_|PLAYWRIGHT_(?!BROWSERS_PATH)|FORCE_COLOR$|NO_COLOR$)/;

/** Runs the stuck test in `file` (under `stuck-app/`) in a Playwright of its own; returns what it printed. */
function nestedRun(file: string): string {
  const out = test.info().outputPath("nested-run");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !OUTER.test(key)));
  const { output } = run(
    `pnpm --filter @featra/desktop exec playwright test -c e2e/stuck-app/playwright.config.ts ${file}`,
    { env: { ...env, FEATRA_STUCK_OUTPUT: out, NO_COLOR: "1" } },
  );
  return stripVTControlCharacters(output);
}

test("BUG-30: a test that times out on a missing locator prints where it stopped and the files it kept", () => {
  test.setTimeout(150_000);
  const text = nestedRun("missing-locator.stuck.ts");

  expect(text).toMatch(
    /Where "waits on a button the app never shows" stopped \(timedOut\):\s+Step: Click\s+(?:Inside: [^\n]*\s+)?At: \S*missing-locator\.stuck\.ts:\d+: await page\.getByRole\("button", \{ name: "BUG-30: not in the app" \}\)\.click\(\);/,
  );
  const kept = keptIn(text);
  expect(kept, text).toEqual([
    expect.stringMatching(/electron-\d+-window-1\.png$/),
    expect.stringMatching(/electron-\d+\.zip$/),
    expect.stringMatching(/electron-\d+-logs[\\/]main\.log$/),
  ]);
  expect(kept.filter((file) => !existsSync(resolve(REPO, file)))).toEqual([]);
});

test("BUG-38: a test that fails a step and removes its profile in finally reports that step's error and keeps the log", () => {
  test.setTimeout(150_000);
  const text = nestedRun("failed-step.stuck.ts");

  expect(text).toMatch(
    /Where "fails a step with its app open, then removes its profile" stopped \(failed\):\s+Step: read a file the app never wrote/,
  );
  expect(text).toMatch(/Its error:\s+Error: ENOENT: no such file or directory, open '[^']*BUG-38-not-there\.json'/);
  expect(text).not.toContain("Test timeout");
  const kept = keptIn(text);
  expect(kept, text).toContainEqual(expect.stringMatching(/electron-\d+-logs[\\/]main\.log$/));
  expect(kept.filter((file) => !existsSync(resolve(REPO, file)))).toEqual([]);
});
