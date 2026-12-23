import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appsOpen, closeLeftRunning, throwAll } from "./evidence.ts";

/**
 * The temporary folders a test uses: its profiles, projects and stand-ins (BUG-38). A spec removes them in `finally`,
 * which runs before the evidence fixture closes the app a failed step left running. Removing a profile under a running
 * app deletes its log before it is kept, and on Windows retries on the files the app holds until the test times out,
 * so the timeout is reported instead of the step's error. So a folder is removed at once only when no app the test
 * launched is open; otherwise it is removed after the fixture has closed the apps and kept their evidence.
 */

/** Folders whose removal waits for the test's apps to close. */
const waiting: string[] = [];

/** What failed in a spec's own teardown, for the fixture's to report. */
const failures: unknown[] = [];

/** Fails the test with `err` from the fixture's teardown, so that it doesn't replace a step's error (BUG-87). */
export function failTeardown(err: unknown): void {
  failures.push(err);
}

/**
 * Removes `dir`. Electron's helper processes can hold files briefly after the app exits, so it retries. Node waits
 * 100 ms longer before each retry, about 20 s in all for one locked path, and a parent folder that is still not empty
 * is retried as long again, so a file a running app holds can keep this going past any test's timeout.
 */
const removeDir = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

/** Removes `dir` now, or, while an app the test launched is open, once teardown has closed it. */
export async function removeWhenAppsClosed(dir: string): Promise<void> {
  if (appsOpen()) waiting.push(dir);
  else await removeDir(dir);
}

/** A new temporary folder named `prefix…`, and what removes it (`removeWhenAppsClosed`). */
export async function tempDir(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  return { dir, dispose: () => removeWhenAppsClosed(dir) };
}

/** A temporary userData folder: the only storage the app sees. Fakes the platform's storage location. */
export const tempUserData = () => tempDir("featra-e2e-");

/** A temporary project folder holding `.featra/config.yaml` with `config`: the project Featra opens. */
export async function tempProject(
  config: string,
): Promise<{ dir: string; config: string; dispose: () => Promise<void> }> {
  const project = await tempDir("featra-project-");
  await mkdir(join(project.dir, ".featra"));
  const file = join(project.dir, ".featra", "config.yaml");
  await writeFile(file, config, "utf8");
  return { ...project, config: file };
}

/**
 * The evidence fixture's teardown: closes the apps the test left running, keeping their evidence (`evidence.ts`),
 * then removes the folders that waited for them. A folder is removed even when an app's close failed, since a hung
 * app was ended. Every failure is reported.
 */
export async function closeAppsThenRemoveDirs(): Promise<void> {
  const failed: unknown[] = failures.splice(0);
  await closeLeftRunning().catch((err: unknown) => failed.push(err));
  for (const dir of waiting.splice(0)) await removeDir(dir).catch((err: unknown) => failed.push(err));
  throwAll(failed, "The test's teardown failed");
}
