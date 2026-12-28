/**
 * Pushing a story's branch again to its open PR (STORY-11, STORY-98): when it comes back into review, and when it is
 * accepted with commits its PR lacks. Never forced. When the PR has commits the branch lacks (GitHub's Update branch,
 * say), a push can't take them: the card says so once, and nothing is pushed or withdrawn until the user brings them in.
 */
import { existsSync } from "node:fs";
import { checksWhere, isMerged } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import type { CheckSettings } from "./check-settings.ts";
import type { CiProven } from "./ci-proven.ts";
import type { Run } from "./git-run.ts";
import { githubRemote } from "./github-detect.ts";
import { pushStory, readPrAt, PR_NOTES, type GithubPrDeps } from "./github-prs.ts";
import { pushNeed, UNVERIFY } from "./pr-ci.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export interface PrPushDeps {
  scan: (dir: string) => Promise<Scan | null>;
  settings: Pick<CheckSettings, "github">;
  git: GithubPrDeps;
  /** The note each story's card shows, by `keyOf`; shared with the PR opens. */
  notes: Map<string, string>;
  /** Scans `dir` again, so the watchers see a changed note. */
  shown: (dir: string) => Promise<unknown>;
  track: <T>(work: Promise<T>) => Promise<T>;
  evidence: (dir: string, id: string, outcome: typeof UNVERIFY) => unknown;
  headMoved: CiProven["headMoved"];
  /** Reads `dir`'s PRs again soon. */
  readSoon: (dir: string) => void;
}

/** How a push reaches the remote while the story's PR is opened: it can be stopped then, and says nothing once it was. */
export interface PushReach {
  run: (dir: string, args: string[]) => Promise<Run>;
  stopped: () => boolean;
}

export function createPrPush({
  scan: scanDir,
  settings,
  git,
  notes,
  shown,
  track,
  evidence,
  headMoved,
  readSoon,
}: PrPushDeps) {
  /** Shows or clears the note that the PR is ahead of the branch; true when it changed. */
  function behind(dir: string, id: string, isBehind: boolean): boolean {
    const key = keyOf(dir, id);
    if (isBehind === (notes.get(key) === PR_NOTES.behind)) return false;
    if (isBehind) notes.set(key, PR_NOTES.behind);
    else notes.delete(key);
    return true;
  }

  /** Whether story `id` was merged, or its worktree at `root` is gone: then a push that failed is no news. */
  async function over(dir: string, id: string, root: string): Promise<boolean> {
    if (!existsSync(root)) return true;
    const card = ownedIn(await scanDir(dir), id)?.owned.card;
    return card !== undefined && isMerged(card);
  }

  /** Pushes story `id`'s branch to its PR; Verified given for an older commit goes first, when checks run in CI. */
  async function pushAgain(dir: string, id: string, reach?: PushReach) {
    const scan = await scanDir(dir);
    const found = ownedIn(scan, id);
    if (!scan || !found?.root || found.owned.owner.kind !== "worktree") return;
    const { card } = found.owned;
    const remote = await githubRemote(dir, git.gitCommand);
    if (!card.pr || !card.branch || !remote) return;
    const pr = await readPrAt(dir, card.pr, git);
    const need = pr ? await pushNeed(dir, card, pr, git) : "none";
    if (need === "behind") {
      if (behind(dir, id, true)) await shown(dir);
      return;
    }
    if (need === "push" && checksWhere(scan.collected.config, await settings.github(dir)) === "ci") {
      await evidence(dir, id, UNVERIFY);
      await headMoved(dir, card, scan.collected.config);
    }
    const { root } = found;
    // Its PR has its base on GitHub. One deleted there since closed the PR, and isn't sent again (BUG-109).
    const sent = await pushStory(root, remote, null, card.branch, git, { remotely: reach?.run }).then(
      (note) => ({ note }),
      (err: unknown) => ({ err }),
    );
    if (reach?.stopped()) return;
    if (("err" in sent || sent.note !== null) && (await over(dir, id, root))) return;
    if ("err" in sent) throw sent.err;
    const { note } = sent;
    if (note === null) notes.delete(keyOf(dir, id));
    else notes.set(keyOf(dir, id), note);
    await shown(dir);
    readSoon(dir);
  }

  const pushing = new Set<string>();
  return {
    pushAgain,
    behind,
    /** Pushes story `id` again in the background, tracked, unless a push of it is under way. */
    pushOnce: (dir: string, id: string): Promise<void> => {
      const key = keyOf(dir, id);
      if (pushing.has(key)) return Promise.resolve();
      pushing.add(key);
      return track(pushAgain(dir, id).finally(() => pushing.delete(key)));
    },
  };
}
