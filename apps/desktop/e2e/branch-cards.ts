import { isMerged, parseCard, type Card } from "@featra/work-format";
import { git } from "./draft-project.ts";

/**
 * A feature branch's cards as the app's own commits leave them (BUG-72). The app commits on a feature branch by itself:
 * a story merged on GitHub gets its card's merge committed there (merge-settle), and a finished feature gets its PR
 * opened and recorded there when the project opens (feature-refresh). A journey that reads the branch's tip, or commits
 * beside it, waits for that commit first. Kept apart from Playwright so a unit test can run it.
 */

/** Card `id`'s file on commit `rev` in `dir`'s repository, parsed; null when it has none. */
function cardAt(dir: string, rev: string, id: string): Card | null {
  const files = git(dir, "ls-tree", "--name-only", rev, ".featra/cards/").split("\n");
  const file = files.find((f) => f.slice(f.lastIndexOf("/") + 1).startsWith(`${id}-`));
  return file ? parseCard(git(dir, "show", `${rev}:${file}`)) : null;
}

/**
 * `branch`'s tip once story `id`'s merge has settled there: its card on that tip says it merged. Else null: the row
 * says Merged from GitHub's PR as soon as GitHub merged it, before the app's commit of the merged card lands.
 */
export function settledTip(dir: string, branch: string, id: string): string | null {
  const tip = git(dir, "rev-parse", branch);
  const card = cardAt(dir, tip, id);
  return card && isMerged(card) ? tip : null;
}

/**
 * `feature`'s card on `branch`, led by chat `lead`, to commit there; null until the app has recorded the feature's PR
 * on it. Built from the branch's card, so the PR the app recorded is kept.
 */
export function leadCard(dir: string, branch: string, feature: Card, lead: string): Card | null {
  const card = cardAt(dir, branch, feature.id);
  return card?.pr ? { ...card, extra: { ...card.extra, "drafted-by": lead } } : null;
}
