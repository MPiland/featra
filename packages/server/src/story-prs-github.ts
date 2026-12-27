/**
 * What story PRs know of GitHub for each project (story-prs.ts): whether it was usable at the last look, and the pushes
 * owed since a look at which it wasn't (BUG-92): a story with a PR that came back into review then has its commits sent
 * once GitHub answers. A PR that is owed isn't kept here: the card and the settings say so (`Followed.owed`).
 */
import { owedPrNote, type GithubUse } from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import { keyOf } from "./story-prs-seen.ts";

/** `back` hears of each project for which GitHub became usable. */
export function createPrsGithub(settings: Pick<CheckSettings, "githubUse">, back: (dir: string) => void) {
  const last = new Map<string, GithubUse>();
  const keep = (dir: string, use: GithubUse) => {
    if (use.usable && last.get(dir)?.usable !== true) back(dir);
    last.set(dir, use);
  };
  /** The stories with a PR moved into review while GitHub wasn't usable, by `keyOf(dir, id)`. */
  const owed = new Set<string>();
  const lineOf = (dir: string) => {
    const use = last.get(dir);
    return use ? owedPrNote(use) : null;
  };

  return {
    /** Asks whether GitHub is usable for `dir`, and keeps the answer; `changed` when the cards' line did. */
    async look(dir: string): Promise<{ use: GithubUse; changed: boolean }> {
      const before = lineOf(dir);
      const use = await settings.githubUse(dir);
      keep(dir, use);
      return { use, changed: lineOf(dir) !== before };
    },
    /** Asks for a click, and keeps the answer only when GitHub is usable, so the card still offers what it did. */
    async ask(dir: string): Promise<GithubUse> {
      const use = await settings.githubUse(dir);
      if (use.usable) keep(dir, use);
      return use;
    },
    /** Whether GitHub was usable at the last look. */
    usable: (dir: string) => last.get(dir)?.usable === true,
    /** What the card of a story owed a PR says while GitHub isn't usable; null when it is, or there is no remote. */
    lineOf,
    /** Story `id`, which has a PR, moved into review while GitHub wasn't usable. */
    owePush: (dir: string, id: string) => void owed.add(keyOf(dir, id)),
    /** Story `id` is owed no push any more; whether it was. */
    settlePush: (dir: string, id: string) => owed.delete(keyOf(dir, id)),
    /** `dir` isn't watched any more. */
    forget(dir: string) {
      last.delete(dir);
      for (const key of owed) if (key.startsWith(keyOf(dir, ""))) owed.delete(key);
    },
  };
}
