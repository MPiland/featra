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

export function createProjectSwitches(dataDir: string) {
  const store = createJsonStore(dataDir, "project-switches.json", normalize);
  return {
    /** Project `dir`'s own setting for `key`, or undefined when its user set none. */
    async read(dir: string, key: ProjectSwitch): Promise<boolean | undefined> {
      return (await store.load())[key][projectKey(dir)];
    },
    /** Sets project `dir`'s `key`; null clears it, so the app default applies. */
    async write(dir: string, key: ProjectSwitch, value: boolean | null): Promise<void> {
      const now = await store.load();
      const { [projectKey(dir)]: _was, ...rest } = now[key];
      await store.save({ ...now, [key]: value === null ? rest : { ...rest, [projectKey(dir)]: value } });
    },
  };
}
