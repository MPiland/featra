import { basename, join } from "node:path";

/** The env var that names a folder to keep every launch's log in, passing tests' too (CI sets it; docs/testing.md). */
export const LOG_DIR_ENV = "FEATRA_E2E_LOG_DIR";

/**
 * Where the `n`th launch's log folder is copied: the test's output folder, which a passing test drops, and, when
 * `keepIn` is set, the test's own subfolder of it, which is kept whatever the test's result.
 */
export function logFolders(outputDir: string, n: number, keepIn = process.env[LOG_DIR_ENV]): [string, ...string[]] {
  const name = `electron-${n}-logs`;
  return [join(outputDir, name), ...(keepIn ? [join(keepIn, basename(outputDir), name)] : [])];
}
