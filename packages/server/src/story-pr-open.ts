/**
 * Opening a story's PR (STORY-11): its branch pushed (never forced) and its PR opened against the feature branch, or an
 * open PR from the branch adopted instead. Recording it on the card is the caller's, in the card lane.
 */
import { checksApply, GITHUB_COPY, prContent } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { githubRemote } from "./github-detect.ts";
import { createPr, openPrFor, pushStory, PR_NOTES, type FoundPr, type GithubPrDeps } from "./github-prs.ts";
import { baseOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export const PR_REFUSALS = {
  notReady: "Only a story in review, with its own folder, can open a PR.",
  hasPr: "This story already has a PR.",
} as const;

/** Pushes and opens (or adopts) story `id`'s PR: the PR, null when it has one already, else why not. */
export async function openStoryPr(
  scanDir: (dir: string) => Promise<Scan | null>,
  dir: string,
  id: string,
  deps: GithubPrDeps,
): Promise<FoundPr | string | null> {
  const scan = await scanDir(dir);
  const found = ownedIn(scan, id);
  if (!scan || !found?.root || found.owned.owner.kind !== "worktree") return PR_REFUSALS.notReady;
  const { card } = found.owned;
  if (!checksApply(card, scan.collected.config)) return PR_REFUSALS.notReady;
  if (card.pr) return null;
  const base = baseOf(scan, card);
  if (!card.branch) return PR_NOTES.branch;
  const remote = await githubRemote(dir, deps.gitCommand);
  if (!remote) return GITHUB_COPY.noRemote;
  const pushed = await pushStory(found.root, remote, base, card.branch, deps);
  if (pushed !== null) return pushed;
  return (
    (await openPrFor(dir, { head: card.branch, base, repo: remote.repo }, deps)) ??
    (await createPr(dir, { base, head: card.branch, ...prContent(card) }, deps))
  );
}
