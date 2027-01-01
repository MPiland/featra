/**
 * Pushing a story's branch again to its open PR (STORY-11, STORY-98): when it comes back into review, and when it is
 * accepted with commits its PR lacks. Never forced. When the PR has commits the branch lacks (GitHub's Update branch,
 * say), a push can't take them: the card says so once, and nothing is pushed or withdrawn until the user brings them in.
 */
import { existsSync } from "node:fs";
import { checksWhere, isMerged, prIsOpen } from "@featra/work-format";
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
  /** What was last said here of each story, by `keyOf`: another note there now is why its PR didn't open. */
  const said = new Map<string, string>();
  function say(key: string, note: string) {
    said.set(key, note);
    notes.set(key, note);
  }

  /** Shows or clears the note that the PR is ahead of the branch; true when it changed. */
  function behind(dir: string, id: string, isBehind: boolean): boolean {
    const key = keyOf(dir, id);
    if (isBehind === (notes.get(key) === PR_NOTES.behind)) return false;
    if (isBehind) say(key, PR_NOTES.behind);
    else notes.delete(key);
    return true;
  }

  /**
   * Takes off story `id`'s note on sending its branch, as it no longer holds; `any` note, once its open PR has the
   * branch's commits. True when there was one.
   */
  function settled(dir: string, id: string, any = false): boolean {
    const key = keyOf(dir, id);
    const holds = !any && notes.get(key) !== said.get(key);
    said.delete(key);
    return !holds && notes.delete(key);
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
    // Closing isn't held up by that read, and nothing is sent once it began (BUG-153).
    if (git.ended?.()) return;
    const need = pr ? await pushNeed(dir, card, pr, git) : "none";
    if (need === "behind") {
      // A closed PR takes no commits, so there is nothing to bring in for it.
      if (prIsOpen(pr?.status) && behind(dir, id, true)) await shown(dir);
      return;
    }
    if (need === "push" && checksWhere(scan.collected.config, await settings.github(dir)) === "ci") {
      await evidence(dir, id, UNVERIFY);
      await headMoved(dir, card, scan.collected.config);
    }
    const { root } = found;
    // Its PR has its base on GitHub. That or its own branch deleted there closed the PR, and neither is sent again
    // (BUG-109, BUG-117). Once the PR is merged, its branch is meant to be gone.
    const { branch } = card;
    const options = { remotely: reach?.run, keepGone: [branch] };
    const sent = await pushStory(root, remote, null, branch, git, options).then(
      (note) => {
        if (note !== PR_NOTES.gone(branch)) return { note };
        return { note: pr?.status.state === "merged" ? null : PR_NOTES.goneWithPr(branch) };
      },
      (err: unknown) => ({ err }),
    );
    if (reach?.stopped()) return;
    if (("err" in sent || sent.note !== null) && (await over(dir, id, root))) return;
    if ("err" in sent) throw sent.err;
    const { note } = sent;
    if (note === null) notes.delete(keyOf(dir, id));
    else say(keyOf(dir, id), note);
    await shown(dir);
    readSoon(dir);
  }

  const pushing = new Set<string>();
  return {
    pushAgain,
    behind,
    settled,
    /** Pushes story `id` again in the background, tracked, unless a push of it is under way. */
    pushOnce: (dir: string, id: string): Promise<void> => {
      const key = keyOf(dir, id);
      if (pushing.has(key)) return Promise.resolve();
      pushing.add(key);
      return track(pushAgain(dir, id).finally(() => pushing.delete(key)));
    },
  };
}
