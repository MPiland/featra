/**
 * Follows what a chat's folder changed while the Changes pane shows it (STORY-26, ADR 0078). The folder is read again
 * and again, not watched: a watch on a big repository costs a handle for each folder on Linux and hears every build.
 * Between reads it waits a second, longer while nothing changes, and always several times as long as the read took, so
 * a big repository is read less often instead of all the time. It ends with the watch.
 */
import { FOLLOWING, type FilePatch, type FolderChanges } from "@featra/work-format";
import { createChangesGit, type ReaderDeps } from "./changes-git.ts";
import { createChangesReader, type SeenFiles } from "./changes-read.ts";
import { resolveTarget, storyChatOf, targetSign, type ChangesTarget } from "./changes-target.ts";
import type { ChatManager } from "./chat-manager-types.ts";
import type { Timers } from "./inbox.ts";
import { loggedError, plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export const { ms: FOLLOW_MS, rest: REST } = FOLLOWING;

const WAITING: FolderChanges = { state: "waiting" };

export interface FolderChangesDeps extends ReaderDeps {
  watches: Pick<WorkWatches, "observe" | "shown" | "fresh">;
  chats: Pick<ChatManager, "dirOf" | "list" | "info">;
  timers: Timers;
  /** Whether `dir` is still an open project: once it isn't, nothing of it is read. */
  isOpen: (dir: string) => boolean;
  log: (message: string) => void;
  /** Milliseconds that only go up, to time a read by. */
  clock?: () => number;
}

export function createFolderChanges({
  watches,
  chats,
  timers,
  isOpen,
  log,
  clock = () => performance.now(),
  ...git
}: FolderChangesDeps) {
  const reader = createChangesReader(git);
  const asks = createChangesGit(git);
  const closing = new AbortController();
  const busy = new Set<Promise<unknown>>();
  /** Counts `work` among what `idle` waits for. */
  const during = <T>(work: Promise<T>): Promise<T> => {
    const settled = work.then(
      () => undefined,
      () => undefined,
    );
    busy.add(settled);
    void settled.then(() => busy.delete(settled));
    return work;
  };

  /** The folder the agent of the story's chat works in; the chat isn't the story's when it is a subagent. */
  const cwdOf = (session: string, id: string) => (chats.info(session) ?? chats.info(id))?.cwd;

  /** What chat `id` reads, as `scan` has it; one that has no story needs no scan. */
  async function targetIn(
    id: string,
    scan: (dir: string) => Scan | null | Promise<Scan | null>,
    signal: AbortSignal,
  ): Promise<ChangesTarget> {
    const dir = chats.dirOf(id) ?? "";
    const chat = storyChatOf(chats.list(dir), id);
    return chat
      ? resolveTarget(await scan(dir), chat.story, cwdOf(chat.session, id), asks, signal)
      : { kind: "folder", dir, from: null };
  }

  /** What chat `id` reads: now, and each time the project's scan says otherwise, until `signal`. */
  async function targetOf(id: string, changed: (target: ChangesTarget) => void, signal: AbortSignal) {
    const dir = chats.dirOf(id) ?? "";
    const chat = storyChatOf(chats.list(dir), id);
    if (chat === null) return targetIn(id, () => null, signal);
    let scan: Scan | null = null;
    let told: string | undefined;
    let turn = 0;
    /** The target `scan` leads to; null once a later scan was asked about, whose answer counts instead. */
    const resolved = async (): Promise<ChangesTarget | null> => {
      const own = ++turn;
      const target = await targetIn(id, () => scan, signal);
      const json = JSON.stringify(target);
      if (own !== turn || json === told || signal.aborted) return null;
      told = json;
      return target;
    };
    const { stop } = await watches.observe(
      dir,
      (now) => {
        scan = now;
        return targetSign(now, chat.story);
      },
      () =>
        void during(
          resolved().then(
            (target) => target && changed(target),
            (err: unknown) => {
              if (!signal.aborted) log(`Couldn't find the folder of ${chat.story}: ${loggedError(err)}`);
            },
          ),
        ),
    );
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    // Overtaken: the later answer has been told as a change.
    return (await resolved()) ?? ({ kind: "waiting" } as const);
  }

  /** One watch: reads its target, then again until `signal`. */
  function follow(dir: string, first: ChangesTarget, changed: (value: FolderChanges) => void, signal: AbortSignal) {
    let target = first;
    let seen: SeenFiles = new Map();
    let last: { value: FolderChanges; json: string } | null = null;
    let quiet = 0;
    let failures = 0;
    let logged = false;
    let timer: unknown;
    let reading = false;
    let again = false;

    /** What the target changed; the last answer once more when a read fails for the first time, as while git moves files. */
    async function read(): Promise<FolderChanges> {
      try {
        const value = await reader.list(target, seen, signal);
        failures = 0;
        logged = false;
        return value;
      } catch (err) {
        failures += 1;
        if (failures === 1 && last?.value.state === "files") return last.value;
        // Logged once for a run of failures, not each time it is tried again.
        if (!logged && !signal.aborted) log(`Couldn't read what ${dir} changed: ${loggedError(err)}`);
        logged = true;
        return { state: "unreadable", reason: plainError(err).message };
      }
    }

    /** Reads once, tells a change, and sets the next read. */
    async function round(): Promise<FolderChanges> {
      timers.clear(timer);
      reading = true;
      let value: FolderChanges;
      let took: number;
      do {
        again = false;
        const start = clock();
        value = await read();
        took = clock() - start;
      } while (again && !signal.aborted);
      reading = false;
      if (signal.aborted) return value;
      const json = JSON.stringify(value);
      quiet = json === last?.json ? Math.min(FOLLOWING.most - 1, quiet + 1) : 0;
      const tell = last !== null && json !== last.json;
      last = { value, json };
      if (tell) changed(value);
      // A merge doesn't change once it is read, and neither does a folder that isn't there: only the scan says so.
      if (target.kind === "folder" || failures > 0)
        timer = timers.set(next, Math.max(FOLLOW_MS * (quiet + 1), took * REST), "changes");
      return value;
    }

    const next = () => (isOpen(dir) && !signal.aborted ? during(round()) : undefined);
    // The pane closed, or Featra does: the next read is taken back.
    signal.addEventListener("abort", () => timers.clear(timer), { once: true });
    return {
      read: () => during(round()),
      retarget(to: ChangesTarget) {
        target = to;
        seen = new Map();
        failures = 0;
        // A read already running is of the old target: its answer is dropped for the new one's.
        if (reading) again = true;
        else void next();
      },
    };
  }

  return {
    /**
     * What chat `id`'s folder changed; then `changed` hears it each time that differs, until `stop`. `keep` gets that
     * `stop` before anything is read, as the pane can close during the first read, which is the longest.
     */
    async watch(id: string, changed: (value: FolderChanges) => void, keep?: (stop: () => void) => void) {
      const ended = new AbortController();
      const signal = AbortSignal.any([ended.signal, closing.signal]);
      let following: ReturnType<typeof follow> | undefined;
      const stop = () => ended.abort();
      keep?.(stop);
      if (signal.aborted) return { value: WAITING, stop };
      try {
        let moved: ChangesTarget | undefined;
        const retarget = (to: ChangesTarget) => (following ? following.retarget(to) : void (moved = to));
        const target = await during(targetOf(id, retarget, signal));
        if (signal.aborted) return { value: WAITING, stop };
        following = follow(chats.dirOf(id) ?? "", moved ?? target, changed, signal);
        return { value: await following.read(), stop };
      } catch (err) {
        // The pane closed while its folder was looked for.
        if (signal.aborted) return { value: WAITING, stop };
        stop();
        throw err;
      }
    },

    /**
     * The changed lines of `path` in chat `id`'s folder. A story's folder is found with the last scan, which can be
     * behind, as when the folder went with the story's merge: what can't be read is read once more with a scan from now.
     */
    async file(id: string, path: string): Promise<FilePatch> {
      const { signal } = closing;
      const read = async () => {
        signal.throwIfAborted();
        return reader.file(await targetIn(id, watches.shown, signal), path, signal);
      };
      const readAgain = async (err: unknown) => {
        const dir = chats.dirOf(id) ?? "";
        /** Whether the file is still a story's: once its chat or project is closed, there is nothing more to read. */
        const open = () => !signal.aborted && isOpen(dir) && storyChatOf(chats.list(dir), id) !== null;
        if (!open()) throw err;
        await watches.fresh(dir);
        if (!open()) throw err;
        return read();
      };
      return during(read().catch(readAgain));
    },

    /** Ends every watch, and the git each runs. */
    close: () => closing.abort(),
    /** Waits for the reads that were running. */
    async idle() {
      while (busy.size > 0) await Promise.all(busy);
    },
  };
}

export type FolderChangesService = ReturnType<typeof createFolderChanges>;
