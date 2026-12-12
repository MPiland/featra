// Where the fake card server's cards live, as the server resolves them (ADR 0002).
import { isMerged, MAIN, type Card, type OwnedCard, type OwnerLocation } from "@featra/work-format";

/**
 * Where a card lives: a started story in its worktree until it merges, then on its feature branch (STORY-12);
 * everything else on main. Every location is checked out here.
 */
function ownerOf(card: Card): OwnerLocation {
  if (!card.branch) return MAIN;
  if (isMerged(card)) return { kind: "feature", branch: featureBranch(card) };
  return { kind: "worktree", branch: card.branch, path: `/worktrees/${card.id}` };
}

export const featureBranch = (story: Card) => `feature/${story.parent ?? ""}`;

const at = (card: Card, owner: OwnerLocation): OwnedCard => ({
  card,
  owner,
  shownFrom: owner,
  path: `.featra/cards/${card.id}.md`,
});

/** `card` where the server finds it; on its feature's branch, which no checkout has, when `away` (STORY-98). */
export const owned = (card: Card, away = false): OwnedCard =>
  at(card, away ? { kind: "feature", branch: featureBranch(card) } : ownerOf(card));
