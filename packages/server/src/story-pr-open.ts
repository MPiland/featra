/**
 * Opening a story's PR (STORY-11): an open PR from its branch adopted, else the branch pushed (never forced) and a PR
 * opened against the feature branch. Recording it on the card is the caller's, in the card lane.
 */
import { checksApply, GITHUB_COPY, prContent } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { runGit, type Run } from "./git-run.ts";
import { readGithubRemote } from "./github-detect.ts";
import {
  branchTip,
  closedPrAt,
  createPr,
  openPrFor,
  openPrsFrom,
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
   * Featra opens it by itself, not the user's click (BUG-97): only while the story is owed one, and not when its branch
   * has an open PR into another branch, or a closed or merged one for the same commits, or GitHub can't say.
   */
  own: boolean;
  /** The PR on its card that this one takes the place of, as that one went into another branch (BUG-104). */
  replaces?: string;
  /** Whether to stop before the next step that changes GitHub. */
  stopped: () => boolean;
  /** How git reaches the remote; as any other git by default. */
  run?: (dir: string, args: string[]) => Promise<Run>;
}

/** Opens (or adopts) story `id`'s PR: the PR, null when it has one already, else why not. */
export async function openStoryPr(
  scanDir: (dir: string) => Promise<Scan | null>,
  dir: string,
  id: string,
  { own, replaces, stopped, run = (cwd, args) => runGit(deps.gitCommand ?? "git", cwd, args) }: OpenOptions,
  deps: GithubPrDeps,
): Promise<FoundPr | string | null | typeof STOPPED> {
  const scan = await scanDir(dir);
  const found = ownedIn(scan, id);
  if (own && scan && !followedOf(scan, id)?.owed) return found?.owned.card.pr ? null : STOPPED;
  if (!scan || !found?.root || found.owned.owner.kind !== "worktree") return PR_REFUSALS.notReady;
  const { card } = found.owned;
  const again = replaces !== undefined && card.pr === replaces;
  if (!again && !checksApply(card, scan.collected.config)) return PR_REFUSALS.notReady;
  if (card.pr && !again) return null;
  const base = baseOf(scan, card);
  if (!card.branch) return PR_NOTES.branch;
  const remote = await readGithubRemote(dir, deps.gitCommand);
  if (remote === undefined) return PR_NOTES.remotes;
  if (!remote) return GITHUB_COPY.noRemote;
  const from = { head: card.branch, repo: remote.repo };

  /** The PR the story has on GitHub already, or why Featra opens none by itself beside one; null when it may. */
  async function there(): Promise<FoundPr | string | null> {
    if (!own) return (await openPrFor(dir, { ...from, base }, deps)) ?? null;
    const open = await openPrsFrom(dir, from, deps);
    const right = open?.find((pr) => pr.base === base);
    if (right) return right;
    const other = open?.[0];
    if (other?.base) return PR_NOTES.elsewhere(other.number, other.base);
    return open === undefined || other ? PR_NOTES.unread : null;
  }
  /** Whether it is still to be opened: for Featra's own, on the card and the settings as they are now. */
  const over = async () => {
    if (stopped()) return true;
    if (!own) return false;
    const now = await scanDir(dir);
    return stopped() || !now || !followedOf(now, id)?.owed;
  };

  // Looked for before the push, which GitHub refuses when a PR's branch is ahead of the story's.
  const had = await there();
  if (had !== null) return had;
  if (own) {
    const tip = await branchTip(dir, card.branch, deps);
    const closed = tip ? await closedPrAt(dir, { ...from, tip }, deps) : false;
    if (closed === undefined) return PR_NOTES.unread;
    if (closed) return PR_NOTES.closed;
  }
  let gone = false;
  const send = async (cwd: string, args: string[]): Promise<Run> => {
    if (args[0] === "push" && (await over())) gone = true;
    return gone ? { code: 1, stdout: "", stderr: "" } : run(cwd, args);
  };
  const pushed = await pushStory(found.root, remote, base, card.branch, deps, {
    remotely: send,
    keepGone: own ? [base, card.branch] : [],
  });
  if (gone || stopped()) return STOPPED;
  if (pushed !== null) return pushed;
  const since = await there();
  if (since !== null) return since;
  if (await over()) return STOPPED;
  return createPr(dir, { base, head: card.branch, ...prContent(card) }, deps);
}
