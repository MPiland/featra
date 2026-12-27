/**
 * What the Inbox says of the stories whose PR was merged on GitHub outside Featra (BUG-94, BUG-100, ADR 0034): what
 * couldn't be removed after that, or what isn't finished in the story's folder, which keeps it from showing as merged.
 * There is one item for each story, changed in place. The user dismisses it; it also goes by itself once nothing it
 * says is still so.
 *
 * Kept beside the card index, in the repository's git directory (`featra/outside-merges.json`), so it outlives a
 * restart and nothing is committed. Its folders are looked at only while there is an item. A folder that can't be read,
 * or whose drive is away, isn't gone.
 */
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  errorMessage,
  isRecord,
  MERGE_MESSAGES,
  normalizeOutsideItem,
  OUTSIDE_COPY,
  toIso,
  type OutsideItem,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { folderMissing, isMissing } from "./folder-missing.ts";
import { createJsonStore } from "./json-store.ts";
import { REMOVE_NOTES } from "./merge-git.ts";
import { isGone } from "./nested-repos.ts";
import { watchProjects } from "./project-watch.ts";
import { unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

/** What a merge outside Featra left to say of a story, whose folder and branch are these. */
export interface OutsideLeft {
  folder: string;
  branch: string;
  notes: string[];
  /** It isn't settled yet: it waits for what is unfinished in its folder, or for the feature's, which is missing. */
  waits?: true;
}

interface Kept extends Omit<OutsideItem, "project">, OutsideLeft {
  /** Dismissed while it waits: the PR poller finds it again at each read, and it isn't shown again. */
  hidden?: true;
}

/** The items of a repository. */
interface Items {
  list: Kept[];
  /** What its file has, as text; null while the file couldn't be read, so `list` is only what was added since. */
  file: string | null;
}

/** What `notes` says of a story that waits because of `why`. */
export const waitingNotes = (why: string) => [why, OUTSIDE_COPY.notYet];

function keptOf(raw: unknown): Kept[] {
  if (!isRecord(raw)) return [];
  const { folder, branch, waits, hidden } = raw;
  const item = normalizeOutsideItem({ ...raw, project: folder });
  if (!item || typeof branch !== "string") return [];
  const { project, ...said } = item;
  const flags = {
    ...(waits === true ? { waits: true as const } : {}),
    ...(hidden === true ? { hidden: true as const } : {}),
  };
  return [{ ...said, folder: project, branch, ...flags }];
}

/** The items in the file: none when there is no file. One that isn't a list is a bad file, as one that isn't JSON is. */
function itemsOf(raw: unknown): Kept[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("It isn't a list.");
  return raw.flatMap(keptOf);
}

/** Whether `folder` is gone: it isn't there, and the folder it was in is. */
async function folderGone(folder: string): Promise<boolean> {
  const missing = await stat(folder).then(() => false, isGone);
  return (
    missing &&
    (await stat(dirname(folder)).then(
      () => true,
      () => false,
    ))
  );
}

/** `item` with what is still so of it, in a repository that has `branches` and `trees`; null when nothing is. */
async function stillSo(item: Kept, { branches, trees }: NonNullable<ReturnType<typeof seenOf>>): Promise<Kept | null> {
  if (item.waits && item.notes.includes(folderMissing(item.folder)))
    return isMissing(item.folder) && trees.some((t) => t.path === item.folder) ? item : null;
  const gone = await folderGone(item.folder);
  if (item.waits) {
    const why = gone ? null : await unfinishedRefusal(item.story, item.folder);
    if (why === MERGE_MESSAGES.folderUnread(item.story)) return item;
    return why === null ? null : { ...item, notes: waitingNotes(why) };
  }
  const notes = item.notes.filter(
    (note) =>
      !(gone && note.includes(item.folder)) &&
      (note !== REMOVE_NOTES.branch(item.branch) || branches.includes(item.branch)),
  );
  return notes.length ? { ...item, notes } : null;
}

/** What the items of a scanned project depend on: a change to it looks at them again. */
function seenOf(scan: Scan | null) {
  if (!scan) return null;
  const { paths, trees, branches } = scan.collected.git;
  return { common: paths.common, trees, branches: branches.map((b) => b.name) };
}

export interface OutsideMergesDeps {
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  now: () => Date;
  log: (message: string) => void;
}

export function createOutsideMerges({ observe, allowed, now, log }: OutsideMergesDeps) {
  /** The items by git directory, as shown, and the git directory of each project. */
  const known = new Map<string, Items>();
  const commons = new Map<string, string>();
  /** What the last scan of each watched project says: how its folders are looked at again on focus. */
  const looks = new Map<string, () => Promise<void>>();
  const listeners = new Set<(items: OutsideItem[]) => void>();
  let queue = Promise.resolve();

  const all = (): OutsideItem[] =>
    [...commons]
      .flatMap(([project, common]) =>
        (known.get(common)?.list ?? [])
          .filter((k) => !k.hidden)
          .map(({ story, title, since, notes }) => ({ project, story, title, since, notes })),
      )
      .toSorted((a, b) => a.since.localeCompare(b.since) || a.story.localeCompare(b.story));
  const tell = () => {
    const current = all();
    for (const listener of listeners) listener(current);
  };

  const failed = (err: unknown) => log(`What merges on GitHub left couldn't be read or saved: ${errorMessage(err)}`);
  const bad = (kept: string) => log(`What merges on GitHub left couldn't be read. The file is kept as ${kept}.`);

  /**
   * Changes the items of project `dir`, whose git directory is `common`, after the changes before it. What the file
   * couldn't take is shown, and saved with the next change; with `orNot` nothing changes then. Rejects either way.
   */
  function change(dir: string, common: string, edit: (items: Kept[]) => Kept[] | Promise<Kept[]>, orNot = false) {
    const store = createJsonStore(join(common, "featra"), "outside-merges.json", itemsOf, { bad });
    const show = (items: Items) => {
      known.set(common, items);
      commons.set(dir, common);
      tell();
    };
    const work = queue.then(async () => {
      let { list, file } = known.get(common) ?? { list: [], file: null };
      try {
        if (file === null) {
          const read = await store.read();
          const added = new Set(list.map((i) => i.story));
          list = [...read.filter((i) => !added.has(i.story)), ...list];
          file = JSON.stringify(read);
        }
        const next = await edit(list);
        if (!orNot) show({ list: next, file });
        const text = JSON.stringify(next);
        if (text !== file) await store.save(next);
        known.set(common, { list: next, file: text });
        if (orNot) tell();
      } catch (err) {
        if (file === null && !orNot) show({ list: await edit(list), file });
        throw err;
      }
    });
    queue = work.catch(() => {});
    return work;
  }
  /** As `change`, for what Featra does by itself: a failure is only logged. */
  const logged = (...args: Parameters<typeof change>): Promise<void> => change(...args).catch(failed);

  async function watchProject(dir: string): Promise<() => void> {
    const look = (seen: ReturnType<typeof seenOf>) => {
      if (!seen) return;
      const again = () =>
        logged(dir, seen.common, async (items) =>
          (await Promise.all(items.map((i) => stillSo(i, seen)))).filter((i) => i !== null),
        );
      looks.set(dir, again);
      void again();
    };
    const { value, stop } = await observe(dir, seenOf, look);
    look(value);
    return () => {
      stop();
      looks.delete(dir);
      commons.delete(dir);
      tell();
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "Merges on GitHub");

  return {
    /** What there is to say of story `card`, merged outside Featra, in place of what was; nothing when it says nothing. */
    set: (dir: string, scan: Scan, card: { id: string; title: string }, left: OutsideLeft): Promise<void> =>
      logged(dir, scan.collected.git.paths.common, (items) => {
        const was = items.find((i) => i.story === card.id);
        const rest = items.filter((i) => i !== was);
        if (left.notes.length === 0) return rest;
        const hidden = was?.hidden && left.waits ? { hidden: was.hidden } : {};
        return [...rest, { story: card.id, title: card.title, since: was?.since ?? toIso(now()), ...left, ...hidden }];
      }),

    /** Story `id` was abandoned: there is nothing more to say of it. */
    drop: (dir: string, scan: Scan, id: string): Promise<void> =>
      logged(dir, scan.collected.git.paths.common, (items) => items.filter((i) => i.story !== id)),

    /**
     * The user's Dismiss of story `id`'s item; throws when it couldn't be saved, and the item stays. One that waits
     * says its next thing once it settles.
     */
    async dismiss(dir: string, id: string): Promise<null> {
      const common = commons.get(dir);
      if (common === undefined) return null;
      const without = (items: Kept[]) =>
        items.flatMap((i) => (i.story !== id ? [i] : i.waits ? [{ ...i, hidden: true as const }] : []));
      await change(dir, common, without, true).catch((err: unknown) => {
        failed(err);
        throw new ApiError(OUTSIDE_COPY.notDismissed);
      });
      return null;
    },

    /** The window regained focus: a folder may be gone, which no scan sees. */
    focus() {
      for (const again of looks.values()) void again();
    },

    /** The items across the open projects now, and each change to `listener` until `stop`. */
    watch(listener: (items: OutsideItem[]) => void): { items: OutsideItem[]; stop: () => void } {
      listeners.add(listener);
      return { items: all(), stop: () => listeners.delete(listener) };
    },

    /** Waits for the watches still starting, and the changes asked for. */
    async idle() {
      await projects.ready();
      await queue;
    },

    close() {
      projects.close();
      listeners.clear();
    },
  };
}

export type OutsideMerges = ReturnType<typeof createOutsideMerges>;
