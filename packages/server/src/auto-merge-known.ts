/**
 * The stories auto-merge last saw ready to merge, kept over a restart (BUG-123). That a story was ready is in its card in
 * its folder, usually not committed, so it can't be read while the folder is missing or in the middle of a rebase. One
 * file in the app's data folder, `auto-merge.json`, by `projectKey`. It only has a story tried again and told of: the
 * merge reads the card and the commit as they are then. A missing or damaged file means no stories.
 */
import { isRecord } from "@featra/work-format/guards";
import { projectKey, type AllowedProjects } from "./allowed-projects.ts";
import { refusedHere, type Candidate } from "./auto-merge-ready.ts";
import { createJsonStore } from "./json-store.ts";
import { loggedError } from "./plain-error.ts";

/** What is kept of a story: enough to know it again and to say what it waits for. */
interface Kept extends Pick<Candidate, "id" | "into" | "head" | "history"> {
  /** What the Dev Lead was told it left behind, once told that it merged at `head`, while it can't settle (BUG-126). */
  merged?: string;
}
type Projects = Record<string, Kept[]>;

const keptOf = (raw: unknown): Kept[] => {
  if (!isRecord(raw)) return [];
  const { id, into, head, history, merged } = raw;
  if (typeof id !== "string" || typeof into !== "string" || typeof head !== "string") return [];
  if (typeof history !== "number") return [];
  return [{ id, into, head, history, ...(typeof merged === "string" ? { merged } : {}) }];
};

const normalize = (raw: unknown): Projects =>
  Object.fromEntries(
    Object.entries(isRecord(raw) ? raw : {})
      .map(([key, list]) => [key, Array.isArray(list) ? list.flatMap(keptOf) : []] as const)
      .filter(([, list]) => list.length > 0),
  );

/** A story as kept, as auto-merge follows it until a scan can read its card. */
const restored = ({ id, into, head, history }: Kept): Candidate => {
  return { id, into, head, history, checked: null, tip: null, hasPr: false, refusal: null };
};

const sameAt = (k: Kept, { id, head }: Candidate) => k.id === id && k.head === head;
/** What the Dev Lead was told that `story`, merged at its commit, left behind, as `now` has it. */
const mergedOf = (now: Kept[], story: Candidate) => now.find((k) => sameAt(k, story))?.merged;

export function createKnownStories(
  dataDir: string | undefined,
  allowed: Pick<AllowedProjects, "has">,
  log: (message: string) => void,
) {
  const store = dataDir ? createJsonStore(dataDir, "auto-merge.json", normalize) : null;
  let loading: Promise<Projects> | undefined;
  const all = (): Promise<Projects> => (loading ??= store?.load() ?? Promise.resolve<Projects>({}));

  /** Why the last save failed: what is on disk is older than `all` then, so the next one is made whatever changed. */
  let unsaved: string | null = null;

  /** Keeps what `change` makes of the stories of `dir`, writing only when that changes something or the last save failed. */
  async function save(dir: string, change: (now: Kept[]) => Kept[]) {
    const projects = await all();
    const key = projectKey(dir);
    const stories = change(projects[key] ?? []);
    if (unsaved === null && JSON.stringify(projects[key] ?? []) === JSON.stringify(stories)) return;
    if (stories.length > 0) projects[key] = stories;
    else delete projects[key];
    if (!store) return;
    const before = unsaved;
    unsaved = await store.save(projects).then(() => null, loggedError);
    if (unsaved !== null && unsaved !== before) log(`The stories ready to merge weren't saved: ${unsaved}`);
  }

  return {
    /** The stories of `dir` that were ready to merge when Featra last ran, by id. */
    last: async (dir: string) => new Map(((await all())[projectKey(dir)] ?? []).map((k) => [k.id, restored(k)])),
    /** The stories of `dir` that are ready now. One whose card says it was refused where it is isn't tried again anyway. */
    keep: (dir: string, stories: Iterable<Candidate>) =>
      save(dir, (now) =>
        [...stories].flatMap((s) => (refusedHere(s) ? [] : keptOf({ ...s, merged: mergedOf(now, s) }))),
      ),
    /**
     * Whether it is news to the Dev Lead that `story` merged at its commit, and left `remains` behind: told before, only
     * something else left behind is. It counts as told from then on, for as long as the story is kept.
     */
    async news(dir: string, story: Candidate, remains: string): Promise<boolean> {
      const told = mergedOf((await all())[projectKey(dir)] ?? [], story);
      if (told !== undefined && (remains === "" || remains === told)) return false;
      await save(dir, (now) => now.map((k) => (sameAt(k, story) ? { ...k, merged: remains } : k)));
      return true;
    },
    /** `dir` is no longer watched: its stories go once it is removed from Featra, and stay when Featra only closes. */
    stopped: async (dir: string) => {
      if (!allowed.has(dir)) await save(dir, () => []);
    },
  };
}
