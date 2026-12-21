import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The app settings file in a userData folder (settings-store.ts). */
export const settingsFile = (dir: string) => join(dir, "settings.json");

/**
 * The stored settings, or none while a fresh profile has no file yet (BUG-10). Settings shows a change at once and the
 * first save lands a moment after, and Playwright's `expect.poll` fails at once on a read that throws instead of
 * trying again, so a missing file reads as none and the poll waits for the save. Any other error still throws.
 */
export async function readSettings(dir: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(settingsFile(dir), "utf8"));
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return {};
    throw err;
  }
}
