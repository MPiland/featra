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
import { join } from "node:path";
import { errorMessage, OUTSIDE_COPY, toIso, type OutsideItem } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { createJsonStore } from "./json-store.ts";
import { createMergeGit } from "./merge-git.ts";
import { itemsOf, seenOf, stillSo, type Kept, type OutsideLeft } from "./outside-item.ts";
import { watchProjects } from "./project-watch.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export { waitingNotes, type OutsideLeft } from "./outside-item.ts";

/** The items of a repository. */
interface Items {
  list: Kept[];
  /** What its file has, as text; null while the file couldn't be read, so `list` is only what was added since. */
  file: string | null;
  /** The stories changed while it couldn't be read: what it says of them is over, whatever `list` has (BUG-105). */
  over?: ReadonlySet<string>;
}

export interface OutsideMergesDeps {
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  now: () => Date;
  log: (message: string) => void;
  gitCommand?: string;
}

export function createOutsideMerges({ observe, allowed, now, log, gitCommand }: OutsideMergesDeps) {
  const git = createMergeGit(gitCommand);
  /** The items by git directory, as shown, and the git directory of each project. */
  const known = new Map<string, Items>();
  const commons = new Map<string, string>();
  /** What the last scan of each watched project says: how its folders are looked at again on focus. */
  const looks = new Map<string, () => Promise<void>>();
  /** Who is told, each with the project it asked for; null for every open one. */
  const listeners = new Map<(items: OutsideItem[]) => void, string | null>();
  let queue = Promise.resolve();

  /**
   * The items of project `dir`, or of every open one: once for each repository then, under the first of its folders
   * in the order they are open (BUG-105).
   */
  function itemsFor(dir: string | null): OutsideItem[] {
    const first = new Map<string, string>();
    for (const project of dir === null ? [...allowed.dirs(), ...commons.keys()] : [dir]) {
      const common = commons.get(project);
      if (common !== undefined && !first.has(common)) first.set(common, project);
    }
    return [...first]
      .flatMap(([common, project]) =>
        (known.get(common)?.list ?? [])
          .filter((k) => !k.hidden)
          .map(({ story, title, since, notes, kind }) =>
            Object.assign({ project, story, title, since, notes }, kind ? { kind } : {}),
          ),
      )
      .toSorted((a, b) => a.since.localeCompare(b.since) || a.story.localeCompare(b.story));
  }
  const tell = () => {
    for (const [listener, dir] of listeners) listener(itemsFor(dir));
  };

  const failed = (err: unknown) => log(`What merges on GitHub left couldn't be read or saved: ${errorMessage(err)}`);
  const bad = (kept: string) => log(`What merges on GitHub left couldn't be read. The file is kept as ${kept}.`);

  /**
   * Changes the items of project `dir`, whose git directory is `common`, after the changes before it. What the file
   * couldn't take is shown, and saved with the next change; with `orNot` nothing changes then. Rejects either way.
   * `about` is the story it is about, whose item in a file that can't be read is over with it.
   */
  function change(
    dir: string,
    common: string,
    edit: (items: Kept[]) => Kept[] | Promise<Kept[]>,
    { orNot = false, about }: { orNot?: boolean; about?: string } = {},
  ) {
    const store = createJsonStore(join(common, "featra"), "outside-merges.json", itemsOf, { bad });
    const show = (items: Items) => {
      known.set(common, items);
      commons.set(dir, common);
      tell();
    };
    const work = queue.then(async () => {
      const { over = new Set<string>(), ...was } = known.get(common) ?? { list: [], file: null };
      let { list, file } = was;
      try {
        if (file === null) {
          const read = await store.read();
          const changed = new Set([...over, ...list.map((i) => i.story)]);
          list = [...read.filter((i) => !changed.has(i.story)), ...list];
          file = JSON.stringify(read);
        }
        const next = await edit(list);
        if (!orNot) show({ list: next, file });
        const text = JSON.stringify(next);
        if (text !== file) await store.save(next);
        known.set(common, { list: next, file: text });
        if (orNot) tell();
      } catch (err) {
        if (file === null && !orNot) {
          const changed = [...over, ...list.map((i) => i.story), ...(about === undefined ? [] : [about])];
          show({ list: await edit(list), file, over: new Set(changed) });
        }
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
          (await Promise.all(items.map((i) => stillSo(i, seen, git)))).filter((i) => i !== null),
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
      logged(
        dir,
        scan.collected.git.paths.common,
        (items) => {
          const was = items.find((i) => i.story === card.id);
          const rest = items.filter((i) => i !== was);
          if (left.notes.length === 0) return rest;
          const hidden = was?.hidden && left.waits && was.pr === left.pr ? { hidden: was.hidden } : {};
          return [
            ...rest,
            { story: card.id, title: card.title, since: was?.since ?? toIso(now()), ...left, ...hidden },
          ];
        },
        { about: card.id },
      ),

    /** Story `id` was abandoned: there is nothing more to say of it. */
    drop: (dir: string, scan: Scan, id: string): Promise<void> =>
      logged(dir, scan.collected.git.paths.common, (items) => items.filter((i) => i.story !== id), { about: id }),

    /**
     * The user's Dismiss of story `id`'s item; throws when it couldn't be saved, and the item stays. One that waits
     * says its next thing once it settles.
     */
    async dismiss(dir: string, id: string): Promise<null> {
      const common = commons.get(dir);
      if (common === undefined) return null;
      const without = (items: Kept[]) =>
        items.flatMap((i) => (i.story !== id ? [i] : i.waits ? [{ ...i, hidden: true as const }] : []));
      await change(dir, common, without, { orNot: true, about: id }).catch((err: unknown) => {
        failed(err);
        throw new ApiError(OUTSIDE_COPY.notDismissed);
      });
      return null;
    },

    /** The window regained focus: a folder may be gone, which no scan sees. */
    focus() {
      for (const again of looks.values()) void again();
    },

    /** The items of project `dir`, or across the open ones, now, and each change to `listener` until `stop`. */
    watch(
      listener: (items: OutsideItem[]) => void,
      dir: string | null = null,
    ): { items: OutsideItem[]; stop: () => void } {
      listeners.set(listener, dir);
      return { items: itemsFor(dir), stop: () => listeners.delete(listener) };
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
