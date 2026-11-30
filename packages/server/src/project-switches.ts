/**
 * A project's switches that only its user may turn on, kept in the app's data folder by `projectKey`, never in the
 * project's config (ADR 0050): a cloned repository, or an agent editing `.featra/config.yaml`, can't switch them on.
 * Today that is `browserTools` (STORY-40). The desktop writes the file when the user switches one in Settings; the server
 * reads it fresh each time it is asked, so a switch applies at once.
 */
import { isRecord } from "@featra/work-format/guards";
import { projectKey } from "./allowed-projects.ts";
import { createJsonStore } from "./json-store.ts";

export const PROJECT_SWITCHES = ["browserTools"] as const;
export type ProjectSwitch = (typeof PROJECT_SWITCHES)[number];

export const isProjectSwitch = (key: string): key is ProjectSwitch =>
  (PROJECT_SWITCHES as readonly string[]).includes(key);

/** The most projects a switch is kept for. */
const MAX_PROJECTS = 1000;

type Switches = Record<ProjectSwitch, Record<string, boolean>>;

/** One switch's projects, as kept: each a boolean, the latest kept. */
const projectsOf = (v: unknown): Record<string, boolean> =>
  Object.fromEntries(
    Object.entries(isRecord(v) ? v : {})
      .filter((e): e is [string, boolean] => typeof e[1] === "boolean")
      .slice(-MAX_PROJECTS),
  );

function normalize(raw: unknown): Switches {
  return { browserTools: projectsOf(isRecord(raw) ? raw.browserTools : undefined) };
}

function switchesIn(dataDir: string) {
  const store = createJsonStore(dataDir, "project-switches.json", normalize);
  /** Writes run one after another, each reading what the last one saved, so quick switches are none of them lost. */
  let queue: Promise<void> = Promise.resolve();
  return {
    /** Project `dir`'s own setting for `key`, or undefined when its user set none. */
    async read(dir: string, key: ProjectSwitch): Promise<boolean | undefined> {
      await queue;
      return (await store.load())[key][projectKey(dir)];
    },
    /**
     * Sets project `dir`'s `key`; null clears it, so the app default applies. A file that isn't JSON is kept as
     * `project-switches.json.bad` before it is written again; one that can't be read (locked) fails the write, so other
     * projects' switches are never saved over.
     */
    write(dir: string, key: ProjectSwitch, value: boolean | null): Promise<void> {
      const next = queue.then(async () => {
        const now = await store.read();
        const { [projectKey(dir)]: _was, ...rest } = now[key];
        await store.save({ ...now, [key]: value === null ? rest : { ...rest, [projectKey(dir)]: value } });
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}

/**
 * One store for each data folder, so every write to its file goes through the same queue: keyed as a project folder
 * is, so one spelt in another case on Windows or macOS is the same.
 */
const opened = new Map<string, ReturnType<typeof switchesIn>>();

export function createProjectSwitches(dataDir: string) {
  const key = projectKey(dataDir);
  const known = opened.get(key);
  if (known) return known;
  const made = switchesIn(dataDir);
  opened.set(key, made);
  return made;
}
