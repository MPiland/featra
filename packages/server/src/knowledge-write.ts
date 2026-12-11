/**
 * Writing a hand-in's files all or none (STORY-97, ADR 0067). Every file is checked against what was read before any
 * is written; then each is written in turn, and if one fails (changed underneath, open in another program, or the
 * card's own write after them) the ones already written are put back. A refused hand-in changes nothing.
 */
import { realpath, rm } from "node:fs/promises";
import { errorMessage } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { LogFs } from "./log-writer.ts";

/** One file to write: where, what it becomes, and what it was when read (null when it wasn't there). */
export interface PlannedWrite {
  /** The name the caller knows the file by, for messages. */
  name: string;
  path: string;
  text: string;
  base: string | null;
}

/** Where a write lands: through a link, its target, so the link stays a link. */
const target = (path: string) => realpath(path).catch(() => path);

/** The refusal when a file changed since it was read. */
export type ChangedMessage = (name: string) => string;

/**
 * Writes every file of `writes`, or none: returns how to put them all back, for when what comes after (the card's
 * write) fails. A failure puts back the ones written and throws an ApiError saying which file and why.
 */
export async function writeAllOrNone(
  fs: LogFs,
  writes: readonly PlannedWrite[],
  changed: ChangedMessage,
): Promise<() => Promise<void>> {
  const resolved = await Promise.all(writes.map(async (w) => ({ ...w, path: await target(w.path) })));
  for (const w of resolved) if ((await fs.read(w.path)) !== w.base) throw new ApiError(changed(w.name));
  const done: typeof resolved = [];
  const undo = async () => {
    for (const w of done.toReversed()) {
      // Put back only what is still this hand-in's: a file saved since then is the user's.
      if (w.base === null) {
        if ((await fs.read(w.path)) === w.text) await rm(w.path, { force: true });
      } else await fs.write(w.path, w.base, w.text);
    }
  };
  for (const w of resolved) {
    let failure: unknown = null;
    try {
      if ((await fs.write(w.path, w.text, w.base)) === "changed") failure = new ApiError(changed(w.name));
    } catch (err) {
      failure = err instanceof ApiError ? err : new ApiError(errorMessage(err));
    }
    if (failure !== null) {
      await undo().catch(() => undefined);
      throw failure;
    }
    done.push(w);
  }
  return undo;
}
