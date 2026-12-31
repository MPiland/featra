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
  /** Whether Featra asked GitHub to merge it at `head`: if GitHub did, it merged on its own (BUG-143). */
  asked?: true | undefined;
  /** What the Dev Lead was told that its merge at `head` waits for. */
  told?: string[];
}
type Projects = Record<string, Kept[]>;

const keptOf = (raw: unknown): Kept[] => {
  if (!isRecord(raw)) return [];
  const { id, into, head, history, merged, asked, told } = raw;
  if (typeof id !== "string" || typeof into !== "string" || typeof head !== "string") return [];
  if (typeof history !== "number") return [];
  const said = Array.isArray(told) ? told.filter((t) => typeof t === "string") : [];
  return [
    {
      id,
      into,
      head,
      history,
      ...(typeof merged === "string" ? { merged } : {}),
      ...(asked === true ? { asked } : {}),
      ...(said.length > 0 ? { told: said } : {}),
    },
  ];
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

/** What is kept over a restart of the stories ready to merge, of what was told of them, and of what GitHub was asked. */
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

  /** What is kept of `story` at the commit it is at. */
  const at = async (dir: string, story: Candidate) =>
    ((await all())[projectKey(dir)] ?? []).find((k) => sameAt(k, story));
  /** Keeps `more` of `story` too, for as long as it is kept at that commit. */
  const add = (dir: string, story: Candidate, more: Partial<Kept>) =>
    save(dir, (now) => now.map((k) => (sameAt(k, story) ? { ...k, ...more } : k)));

  return {
    /** The stories of `dir` that were ready to merge when Featra last ran, by id. */
    last: async (dir: string) => new Map(((await all())[projectKey(dir)] ?? []).map((k) => [k.id, restored(k)])),
    /**
     * The stories of `dir` that are ready now, and what is known of the ones the user holds (`held`): let go, they are
     * told of no second time. One whose card says it was refused where it is isn't tried again anyway.
     */
    keep: (dir: string, stories: readonly Candidate[], held: readonly string[]) =>
      save(dir, (now) => [
        ...stories.flatMap((s) => (refusedHere(s) ? [] : keptOf({ ...now.find((k) => sameAt(k, s)), ...s }))),
        ...now.filter(({ id }) => held.includes(id) && !stories.some((s) => s.id === id)),
      ]),
    /**
     * Whether it is news to the Dev Lead that `story` merged at its commit, and left `remains` behind: `told` before, only
     * something else left behind is. It counts as told from then on, for as long as the story is kept.
     */
    async news(dir: string, story: Candidate, remains: string, told?: string): Promise<boolean> {
      if (told !== undefined && (remains === "" || remains === told)) return false;
      await add(dir, story, { merged: remains });
      return true;
    },
    /** Whether it is news to the Dev Lead that `story` waits for `what` at its commit: also not when told before a restart. */
    async waiting(dir: string, story: Candidate, what: string): Promise<boolean> {
      const told = (await at(dir, story))?.told ?? [];
      if (told.includes(what)) return false;
      await add(dir, story, { told: [...told, what] });
      return true;
    },
    /** Featra is about to ask GitHub to merge `story` at its commit, or, not `asked`, GitHub refused to. */
    asking: (dir: string, story: Candidate, asked: boolean) => add(dir, story, { asked: asked || undefined }),
    /** What is kept of `story` at its commit. */
    of: at,
    /** `dir` is no longer watched: its stories go once it is removed from Featra, and stay when Featra only closes. */
    stopped: async (dir: string) => {
      if (!allowed.has(dir)) await save(dir, () => []);
    },
  };
}

export type KnownStories = ReturnType<typeof createKnownStories>;
