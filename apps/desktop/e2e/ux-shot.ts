import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { sizeTo } from "./size.ts";

/** Where the screens land: CI uploads this folder as `ux-screens-windows` / `ux-screens-ubuntu` for design review. */
export const UX_DIR = join(
  fileURLToPath(new URL("../test-results/ux", import.meta.url)),
  process.platform === "win32" ? "windows" : process.platform,
);

/** The size the screens are reviewed at, where everything must look right (STORY-62, decisions.md 2026-11-16). */
export const REVIEW_SIZE = { width: 1280, height: 800 } as const;

/**
 * Sizes the window's content to REVIEW_SIZE. A journey that takes screens calls it right after launch, so its screens
 * are taken at that size whatever the screen the tests run on (a CI runner's can be smaller than the window's default).
 */
export const atReviewSize = (app: ElectronApplication, page: Page) =>
  sizeTo(app, page, REVIEW_SIZE.width, REVIEW_SIZE.height);

/**
 * Saves the whole window, at REVIEW_SIZE (`atReviewSize`), as `test-results/ux/<os>/<name>.png` for the design review of a
 * story's screens (decisions.md, 2026-11-16, "Design review of screenshots"), and again in the dark theme as
 * `<name>-dark.png` (STORY-80). Call it from a journey right after the assertions that put a new or changed screen in
 * the state to review; `show` scrolls that part into view first. Names are unique across the suite:
 * `<feat>-<surface>-<state>`.
 *
 * It asserts nothing about the screen. A light screen that can't be taken is logged and skipped; once it is taken, its
 * dark twin must be too: a dark capture that fails fails the test (PR #107 review), and the run's teardown fails if a
 * light screen has no twin (`missingDarkTwins`), so the dark theme's review is never silently short.
 */
export async function uxShot(page: Page, name: string, show?: Locator): Promise<void> {
  if (await windowShot(page, name, show)) await inDark(page, () => capture(page, `${name}-dark`));
}

/** The window as it shows now, saved as `<name>.png`; a screen that can't be taken is logged and skipped (false). */
export const windowShot = (page: Page, name: string, show?: Locator): Promise<boolean> =>
  lenient(name, () => capture(page, name, show));

/** The window as it shows now, saved as `<name>.png`: one theme. It throws if the screen can't be taken. */
export async function capture(page: Page, name: string, show?: Locator): Promise<void> {
  await show?.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => {});
  await mkdir(UX_DIR, { recursive: true });
  await page.screenshot({ path: join(UX_DIR, `${name}.png`), timeout: 5_000 });
}

/** Runs `shoot`, logging and skipping a screen it can't take: true if it was saved. */
export async function lenient(name: string, shoot: () => Promise<void>): Promise<boolean> {
  try {
    await shoot();
    return true;
  } catch (err) {
    process.stderr.write(`uxShot: skipped ${name}: ${err instanceof Error ? err.message : String(err)}\n`);
    return false;
  }
}

/**
 * Runs `shoot` with the window in the dark theme, then puts the theme back as it was: the OS's scheme as the page
 * matched it, and a theme pinned in Settings (`data-theme`). The theme's own transitions finish before the shot. A
 * failure to switch the theme or to take the shot is the caller's: it is thrown, after the theme is put back.
 */
export async function inDark(page: Page, shoot: () => Promise<void>): Promise<void> {
  const was = await page.evaluate(() => ({
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    pinned: document.documentElement.getAttribute("data-theme"),
  }));
  try {
    await page.emulateMedia({ colorScheme: "dark" });
    if (was.pinned !== null) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await settled(page);
    await shoot();
  } finally {
    const { dark, pinned } = was;
    await page.emulateMedia({ colorScheme: dark ? "dark" : "light" }).catch(() => {});
    if (pinned !== null)
      await page.evaluate((p) => document.documentElement.setAttribute("data-theme", p), pinned).catch(() => {});
    await settled(page);
  }
}

/** Waits until the page's finite animations and transitions (a theme's colours easing) have finished. */
const settled = (page: Page) =>
  page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity),
      undefined,
      { timeout: 2_000 },
    )
    .then(
      () => {},
      () => {},
    );

/**
 * Saves `png`, a screen composed by the journey, as `uxShot` saves the window: for a screen the window's own capture
 * can't show whole, such as the Browser pane's page, which is a view of its own over the window (STORY-74). It throws
 * if the file can't be written.
 */
export async function uxImage(name: string, png: Buffer): Promise<void> {
  await mkdir(UX_DIR, { recursive: true });
  await writeFile(join(UX_DIR, `${name}.png`), png);
}

/** The light screens among `files` with no `-dark` twin beside them (STORY-80). */
export function missingDarkTwins(files: readonly string[]): string[] {
  const have = new Set(files);
  return files
    .filter((f) => f.endsWith(".png") && !f.endsWith("-dark.png"))
    .filter((f) => !have.has(f.replace(/\.png$/, "-dark.png")));
}

/** The light screens the run saved without their dark twin; none if it saved no screens. */
export async function screensMissingDark(dir: string = UX_DIR): Promise<string[]> {
  const files = await readdir(dir).catch(() => [] as string[]);
  return missingDarkTwins(files);
}
