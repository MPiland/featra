/**
 * What story PRs know of GitHub for each project (story-prs.ts): whether it was usable at the last look, and the PRs
 * owed since a look that couldn't tell (BUG-92). A story moved into review then gets its PR once GitHub answers.
 */
import type { GithubUse } from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import { keyOf } from "./story-prs-seen.ts";

export function createPrsGithub(settings: Pick<CheckSettings, "githubUse">) {
  const last = new Map<string, Pick<GithubUse, "usable" | "unknown">>();
  /** The stories moved into review while it wasn't known, by `keyOf(dir, id)`. */
  const owed = new Set<string>();

  return {
    /** Asks whether GitHub is usable for `dir`, and keeps the answer. */
    async look(dir: string): Promise<GithubUse> {
      const use = await settings.githubUse(dir);
      last.set(dir, use);
      return use;
    },
    /** Asks for a click, and keeps the answer only when GitHub is usable, so the card still offers what it did. */
    async ask(dir: string): Promise<GithubUse> {
      const use = await settings.githubUse(dir);
      if (use.usable) last.set(dir, use);
      return use;
    },
    /** Whether GitHub was usable at the last look. */
    usable: (dir: string) => last.get(dir)?.usable === true,
    /** Whether the last look couldn't tell. */
    unsure: (dir: string) => last.get(dir)?.unknown === true,
    /** Story `id` moved into review while GitHub couldn't be checked. */
    owe: (dir: string, id: string) => void owed.add(keyOf(dir, id)),
    owes: (dir: string, id: string) => owed.has(keyOf(dir, id)),
    /** Story `id` is owed nothing any more; whether it was. */
    settle: (dir: string, id: string) => owed.delete(keyOf(dir, id)),
    /** `dir` isn't watched any more. */
    forget(dir: string) {
      last.delete(dir);
      for (const key of owed) if (key.startsWith(keyOf(dir, ""))) owed.delete(key);
    },
  };
}
