/**
 * Writing a hand-in's files all or none (STORY-97, ADR 0067). Every file is checked before any is written: through a
 * link, where it lands must still be one of the project's knowledge files, and it must be as it was read. Then each is
 * written in turn, and if one fails (changed underneath, open in another program, or the card's own write after them)
 * the ones already written are put back, and the folders made for them taken away. A refused hand-in changes nothing.
 */
import { lstat, realpath, rm, rmdir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { errorMessage, isKnowledgePath } from "@featra/work-format";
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

/** A refusal naming the file. */
export type ChangedMessage = (name: string) => string;

export interface WriteMessages {
  /** The file changed since it was read. */
  changed: ChangedMessage;
  /** The file is a link to somewhere other than a knowledge file of the project. */
  outside: ChangedMessage;
}

/** Resolves links: the platform's `realpath`, unless a test stands in for links this machine can't make. */
export type RealPath = (path: string) => Promise<string>;

/**
 * Where a write to `path` lands, links followed, and the folders it makes on the way, outermost first. A file not
 * there yet lands in its nearest folder that is. Null for a link that leads nowhere: writing it would follow it.
 */
async function landing(path: string, real: RealPath): Promise<{ at: string; made: string[] } | null> {
  const rest: string[] = [];
  for (let at = path; ; at = dirname(at)) {
    try {
      const found = await real(at);
      const parts = rest.toReversed();
      const made = parts.slice(0, -1).map((_, i) => join(found, ...parts.slice(0, i + 1)));
      return { at: join(found, ...parts), made };
    } catch {
      const there = await lstat(at).then(
        () => true,
        () => false,
      );
      if (there || dirname(at) === at) return null;
      rest.push(basename(at));
    }
  }
}

/** Whether `at` is a knowledge file inside the project whose real folder is `top`. */
function isKnowledgeIn(top: string, at: string): boolean {
  const rel = relative(top, at);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return false;
  return isKnowledgePath(rel.split(sep).join("/"));
}

/**
 * Writes every file of `writes` in the project at `root`, or none: returns how to put them all back, for when what
 * comes after (the card's write) fails. A failure puts back the ones written and throws an ApiError saying which file
 * and why.
 */
export async function writeAllOrNone(
  fs: LogFs,
  root: string,
  writes: readonly PlannedWrite[],
  messages: WriteMessages,
  real: RealPath = realpath,
): Promise<() => Promise<void>> {
  const top = await real(root);
  const resolved = await Promise.all(
    writes.map(async (w) => {
      const landed = await landing(w.path, real);
      if (!landed || !isKnowledgeIn(top, landed.at)) throw new ApiError(messages.outside(w.name));
      return { ...w, path: landed.at, made: landed.made };
    }),
  );
  for (const w of resolved) if ((await fs.read(w.path)) !== w.base) throw new ApiError(messages.changed(w.name));
  const made = [...new Set(resolved.flatMap((w) => w.made))];
  const done: typeof resolved = [];
  const undo = async () => {
    for (const w of done.toReversed()) {
      // Put back only what is still this hand-in's: a file saved since then is the user's.
      if (w.base === null) {
        if ((await fs.read(w.path)) === w.text) await rm(w.path, { force: true });
      } else await fs.write(w.path, w.base, w.text);
    }
    // The folders made for new files, deepest first; one the user has put a file in since stays.
    for (const dir of made.toSorted((a, b) => b.length - a.length)) await rmdir(dir).catch(() => undefined);
  };
  for (const w of resolved) {
    let failure: unknown = null;
    try {
      if ((await fs.write(w.path, w.text, w.base)) === "changed") failure = new ApiError(messages.changed(w.name));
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
