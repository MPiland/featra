/**
 * Git in a repository Featra doesn't own (BUG-93): one found inside a story's folder. Its config can name programs that
 * even `git status` runs (`core.fsmonitor`, a filter's `clean`), so those are turned off, by its own names, and nothing
 * is fetched, written or run there. It is always named with `--git-dir`: a broken one would otherwise make git answer
 * for the repository around it, that it has no changes. It never runs in the repository's folder: Windows looks for
 * programs there first, and can't start one in a folder whose path is longer than 260 characters.
 */
import { homedir } from "node:os";
import { NO_PROMPTS, type GitOptions, type Run } from "./git-run.ts";
import type { Config } from "./received.ts";

export type Git = (root: string, args: string[], options?: GitOptions) => Promise<Run>;

/** A repository to ask, and the folder it is asked about; without one, only its commits can be. */
export interface ForeignRepo {
  gitDir: string;
  workTree: string | null;
}

/** What git answered; null when it couldn't, or warned that its answer may not be whole. */
export type Ask = (args: string[], input?: string) => Promise<string | null>;

const COMPLAINT = /^(?:error|fatal|warning): /m;
/** A filter's settings: `filter.<name>.<what>`, where the name can hold anything, or be empty. */
const FILTER = /^filter\.([\s\S]*)\.[^.]+$/;

const OFF = [
  ["core.fsmonitor", "false"],
  ["core.hooksPath", "/dev/null"],
  ["log.showSignature", "false"],
] as const;

/** `settings` as git reads them from the environment, after those the user's own environment has; they win. */
function configEnv(settings: readonly (readonly [string, string])[]): Record<string, string> {
  const first = Number(process.env.GIT_CONFIG_COUNT) || 0;
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(first + settings.length) };
  for (const [i, [key, value]] of settings.entries()) {
    env[`GIT_CONFIG_KEY_${first + i}`] = key;
    env[`GIT_CONFIG_VALUE_${first + i}`] = value;
  }
  return env;
}

const QUIET = {
  LC_ALL: "C",
  // Settings given with `git -c` to a git that started Featra: they would win over those here.
  GIT_CONFIG_PARAMETERS: "",
  GIT_OPTIONAL_LOCKS: "0",
  ...NO_PROMPTS,
  // A partial clone would fetch what it lacks.
  GIT_NO_LAZY_FETCH: "1",
  GIT_ALLOW_PROTOCOL: "none",
  GIT_NO_REPLACE_OBJECTS: "1",
} as const;

/** How to ask `repo`, and its settings; null when those can't be read. */
export async function openForeign(git: Git, repo: ForeignRepo): Promise<{ ask: Ask; config: Config } | null> {
  const where = ["--no-pager", "--git-dir", repo.gitDir, ...(repo.workTree ? ["--work-tree", repo.workTree] : [])];
  const asking =
    (settings: readonly (readonly [string, string])[]): Ask =>
    async (args, input) => {
      const env = { ...QUIET, ...configEnv(settings) };
      const r = await git(homedir(), [...where, ...args], { env, input }).catch(() => null);
      return r?.code === 0 && !COMPLAINT.test(r.stderr) ? r.stdout : null;
    };
  // Reading the config runs nothing it names.
  const listed = await asking(OFF)(["config", "--list", "-z"]);
  if (listed === null) return null;
  const config = listed.split("\0").map((entry) => {
    const [key = "", ...rest] = entry.split("\n");
    return [key, rest.join("\n")] as const;
  });
  const filters = new Set(config.flatMap(([key]) => FILTER.exec(key)?.[1] ?? []));
  const off = [...filters].flatMap((name) => [
    [`filter.${name}.clean`, ""] as const,
    [`filter.${name}.process`, ""] as const,
    [`filter.${name}.required`, "false"] as const,
  ]);
  return { ask: asking([...OFF, ...off]), config };
}
