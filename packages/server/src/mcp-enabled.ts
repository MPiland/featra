import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  autoMergeOn,
  CONFIG_FILE,
  DEFAULT_PROJECT_SWITCHES,
  isKnowledgePermission,
  isRecord,
  knowledgePermission,
  maxStoryAgents,
  mcpEnabled,
  type KnowledgePermission,
} from "@featra/work-format";
import { createProjectSwitches } from "./project-switches.ts";

/** A file's text, or null when it isn't there or can't be read: the setting then isn't set there. */
async function textOf(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

/** The app-wide default for a work setting (Settings > Workflow, in the app's `settings.json`), when the file sets one. */
function appDefault(settings: string | null, key: string): unknown {
  try {
    const raw: unknown = settings === null ? null : JSON.parse(settings);
    const work = isRecord(raw) ? raw.work : null;
    return isRecord(work) ? work[key] : undefined;
  } catch {
    return undefined;
  }
}

/** The project's config and the app's settings, as text: both read only, each time they are asked for. */
async function settingsText(dataDir: string | undefined, dir: string) {
  return {
    config: await textOf(join(dir, ...CONFIG_FILE.split("/"))),
    settings: dataDir ? await textOf(join(dataDir, "settings.json")) : null,
  };
}

/**
 * Whether a project's agents get the Featra MCP (ADR 0006): the project's `.featra/config.yaml`, else the app default
 * from `dataDir`'s `settings.json` (read only, never written), else on. Read whenever an agent starts and whenever one
 * logs, so turning it off in Settings reaches chats that are already running.
 */
export function readMcpEnabled(dataDir: string | undefined): (dir: string) => Promise<boolean> {
  return async (dir) => {
    const { config, settings } = await settingsText(dataDir, dir);
    const fallback = appDefault(settings, "mcp");
    return mcpEnabled(config, typeof fallback === "boolean" ? fallback : undefined);
  };
}

/**
 * Whether a project's agents get the browser tools (STORY-40): the project's switch its user set on this computer
 * (project-switches.ts, never its config: ADR 0050), else the app default, else off. Read each time an agent lists its
 * tools or calls one, so Settings applies at once.
 */
export function readBrowserTools(dataDir: string | undefined): (dir: string) => Promise<boolean> {
  const switches = dataDir ? createProjectSwitches(dataDir) : null;
  return async (dir) => {
    const own = await switches?.read(dir, "browserTools");
    if (own !== undefined) return own;
    const fallback = appDefault(dataDir ? await textOf(join(dataDir, "settings.json")) : null, "browserTools");
    return typeof fallback === "boolean" ? fallback : DEFAULT_PROJECT_SWITCHES.browserTools;
  };
}

/** What the project lets agents do to its knowledge files (`knowledge`), read the same way. */
export function readKnowledge(dataDir: string | undefined): (dir: string) => Promise<KnowledgePermission> {
  return async (dir) => {
    const { config, settings } = await settingsText(dataDir, dir);
    const fallback = appDefault(settings, "knowledge");
    return knowledgePermission(config, isKnowledgePermission(fallback) ? fallback : undefined);
  };
}

/**
 * Whether a project's agents get the Featra tools at all: the MCP is on and the knowledge setting isn't read-only,
 * which withholds the whole MCP (agent-bridge's `attach`). A UAT Tester can't save its scenarios without them.
 */
export function readAgentTools(dataDir: string | undefined): (dir: string) => Promise<boolean> {
  const enabled = readMcpEnabled(dataDir);
  const knowledge = readKnowledge(dataDir);
  return async (dir) => (await enabled(dir)) && (await knowledge(dir)) !== "read-only";
}

/**
 * Whether a project's Verified and Proven stories merge on their own (STORY-59): its `autoMerge`, else the app default,
 * else on. Read before each check, so a change in Settings applies to the next one.
 */
export function readAutoMerge(dataDir: string | undefined): (dir: string) => Promise<boolean> {
  const fallback = readAppAutoMerge(dataDir);
  return async (dir) => autoMergeOver(dir, await fallback());
}

/** Project `dir`'s auto-merge setting: its own `autoMerge`, else the app default `fallback`, else on. */
export async function autoMergeOver(dir: string, fallback: boolean | undefined): Promise<boolean> {
  return autoMergeOn((await settingsText(undefined, dir)).config, fallback);
}

/** The app default for `autoMerge` alone (Settings > Workflow), undefined when the app's settings set none. */
export function readAppAutoMerge(dataDir: string | undefined): () => Promise<boolean | undefined> {
  return async () => {
    const value = appDefault(dataDir ? await textOf(join(dataDir, "settings.json")) : null, "autoMerge");
    return typeof value === "boolean" ? value : undefined;
  };
}

/** The most story sessions a project runs at once (STORY-9): its `maxStoryAgents`, else the app default, else 3. */
export function readMaxStoryAgents(dataDir: string | undefined): (dir: string) => Promise<number> {
  return async (dir) => {
    const { config, settings } = await settingsText(dataDir, dir);
    const fallback = appDefault(settings, "maxStoryAgents");
    return maxStoryAgents(
      config,
      typeof fallback === "number" && Number.isInteger(fallback) && fallback >= 1 ? fallback : undefined,
    );
  };
}
