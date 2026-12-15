import { CARDS_DIR, idFromFileName, isMerged, parseCard, type Card } from "@featra/work-format";
import { tryGit } from "./draft-project.ts";

/**
 * A feature branch's cards as the app's own commits leave them (BUG-72). The app commits on a feature branch by itself:
 * a story merged on GitHub gets its card's merge committed there (merge-settle), and a finished feature gets its PR
 * opened and recorded there when the project opens (feature-refresh). A journey that reads the branch's tip, or commits
 * beside it, waits for that commit first. Kept apart from Playwright so a unit test can run it.
 */

/**
 * Card `id`'s file on commit `rev` in `dir`'s repository, parsed; null when it has none, or git can't read it yet. Polled,
 * so a read that fails is tried again rather than reported (`tryGit`).
 */
function cardAt(dir: string, rev: string, id: string): Card | null {
  const files = tryGit(dir, "ls-tree", "--name-only", rev, `${CARDS_DIR}/`)?.split("\n") ?? [];
  const file = files.find((f) => idFromFileName(f.slice(CARDS_DIR.length + 1)) === id);
  const text = file ? tryGit(dir, "show", `${rev}:${file}`) : null;
  return text ? parseCard(text) : null;
}

/**
 * `branch`'s tip once story `id`'s merge has settled there: its card on that tip says it merged. Else null: the row
 * says Merged from GitHub's PR as soon as GitHub merged it, before the app's commit of the merged card lands.
 */
export function settledTip(dir: string, branch: string, id: string): string | null {
  const tip = tryGit(dir, "rev-parse", "--verify", "-q", branch);
  const card = tip ? cardAt(dir, tip, id) : null;
  return tip && card && isMerged(card) ? tip : null;
}

/**
 * `feature`'s card on `branch`, led by chat `lead`, to commit there; null until the app has recorded the feature's PR
 * on it. Built from the branch's card, so the PR the app recorded is kept.
 */
export function leadCard(dir: string, branch: string, feature: Card, lead: string): Card | null {
  const card = cardAt(dir, branch, feature.id);
  return card?.pr ? { ...card, extra: { ...card.extra, "drafted-by": lead } } : null;
}
