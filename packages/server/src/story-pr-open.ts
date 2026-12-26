/**
 * Opening a story's PR (STORY-11): its branch pushed (never forced) and its PR opened against the feature branch, or an
 * open PR from the branch adopted instead. Recording it on the card is the caller's, in the card lane.
 */
import { checksApply, GITHUB_COPY, prContent } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { readGithubRemote } from "./github-detect.ts";
import {
  branchTip,
  closedPrAt,
  createPr,
  openPrFor,
  pushStory,
  PR_NOTES,
  type FoundPr,
  type GithubPrDeps,
} from "./github-prs.ts";
import { baseOf, followedOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export const PR_REFUSALS = {
  notReady: "Only a story in review, with its own folder, can open a PR.",
  hasPr: "This story already has a PR.",
} as const;

/** The story is to have no PR now: it is being abandoned, or Featra doesn't owe it one any more. */
export const STOPPED = Symbol("stopped");

export interface OpenOptions {
  /**
   * Featra opens it by itself, not the user's click (BUG-97): only while the story is owed one, and not when GitHub has
   * a closed or merged PR for the same commits, or can't say.
   */
  own: boolean;
  /** Whether to stop before the next step that changes GitHub. */
  stopped: () => boolean;
}

/** Pushes and opens (or adopts) story `id`'s PR: the PR, null when it has one already, else why not. */
export async function openStoryPr(
  scanDir: (dir: string) => Promise<Scan | null>,
  dir: string,
  id: string,
  { own, stopped }: OpenOptions,
  deps: GithubPrDeps,
): Promise<FoundPr | string | null | typeof STOPPED> {
  const scan = await scanDir(dir);
  const found = ownedIn(scan, id);
  if (own && scan && !followedOf(scan, id)?.owed) return found?.owned.card.pr ? null : STOPPED;
  if (!scan || !found?.root || found.owned.owner.kind !== "worktree") return PR_REFUSALS.notReady;
  const { card } = found.owned;
  if (!checksApply(card, scan.collected.config)) return PR_REFUSALS.notReady;
  if (card.pr) return null;
  const base = baseOf(scan, card);
  if (!card.branch) return PR_NOTES.branch;
  const remote = await readGithubRemote(dir, deps.gitCommand);
  if (remote === undefined) return PR_NOTES.remotes;
  if (!remote) return GITHUB_COPY.noRemote;
  const from = { head: card.branch, base, repo: remote.repo };
  if (own) {
    const open = await openPrFor(dir, from, deps);
    const tip = await branchTip(dir, card.branch, deps);
    const closed = open === null && tip ? await closedPrAt(dir, { ...from, tip }, deps) : false;
    if (open === undefined || closed === undefined) return PR_NOTES.unread;
    if (closed) return PR_NOTES.closed;
  }
  if (stopped()) return STOPPED;
  const pushed = await pushStory(found.root, remote, base, card.branch, deps);
  if (pushed !== null) return pushed;
  const open = await openPrFor(dir, from, deps);
  if (open) return open;
  if (stopped()) return STOPPED;
  return createPr(dir, { base, head: card.branch, ...prContent(card) }, deps);
}
