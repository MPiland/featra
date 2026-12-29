/**
 * A file written whole or not at all (ADR 0017): the text goes to a temporary file in the same folder, then a rename
 * replaces the file, so no reader sees half of it. The temporary name starts with a dot and ends `.featra-tmp`, so a
 * crash's leftover is never read as a card or as the config. Kept apart from the card actions so the config writer
 * can use it without them.
 */
import { randomBytes } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { retryBusy } from "./busy-retry.ts";

export interface AtomicIo {
  rename?: typeof rename;
  pause?: (ms: number) => Promise<unknown>;
}

/** How the names `tempFor` gives end. */
export const TEMP_SUFFIX = ".featra-tmp";

/** The names `tempFor` gives, and no others, for git to leave out (`excludeTempFiles`). */
export const TEMP_FILES = `.${"[0-9a-f]".repeat(12)}${TEMP_SUFFIX}`;

/** The temporary file `writeAtomic` writes before it replaces `file`. */
export const tempFor = (file: string) => join(dirname(file), `.${randomBytes(6).toString("hex")}${TEMP_SUFFIX}`);

const TEMP_NAME = /^\.[0-9a-f]{12}\.featra-tmp$/;

/**
 * Whether `path`, as git gives it, is a temporary file of Featra's or in such a folder (`restoreFile`): there while a
 * save runs or after a crash, and never someone's work (BUG-134). A name only like it is the user's.
 */
export const isTempFile = (path: string) => path.split("/").some((name) => TEMP_NAME.test(name));

/**
 * Writes `text` (as UTF-8) to `file` through a temporary file in the same folder. A rename that Windows refuses because a scan
 * or a scanner has the file open is tried again a few times (BUG-16).
 */
export async function writeAtomic(
  file: string,
  text: string | Buffer,
  { rename: move = rename, pause }: AtomicIo = {},
) {
  const temp = tempFor(file);
  try {
    await writeFile(temp, text, "utf8");
    await retryBusy(() => move(temp, file), pause);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}
