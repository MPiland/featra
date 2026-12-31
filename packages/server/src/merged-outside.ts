/**
 * A story's PR merged on GitHub outside Featra (STORY-12, ADR 0034), which the PR poller found: the story settles as a
 * merge Featra made does, and what couldn't be removed is an Inbox item (BUG-94), as there was no click to answer.
 * While something unfinished in its folder has taken the folder off the story's branch, git keeps the card that isn't
 * committed there, so nothing is settled: the item says what the story waits for, and the poller comes back (BUG-100).
 * The same while the feature branch's own folder is missing, as the card couldn't be written there (BUG-102).
 *
 * A PR merged into another branch than the feature's doesn't settle its story while the feature lacks the work: its
 * folder and branches stay, and the item says where the PR went (BUG-104).
 */
import { errorMessage, isMerged, OUTSIDE_COPY, PR_STAGE_COPY, stageCategory } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { folderMissing, isMissing } from "./folder-missing.ts";
import { githubRemote } from "./github-detect.ts";
import type { MergeGit } from "./merge-git.ts";
import { featureBranchOf, type MergeSettle } from "./merge-settle.ts";
import { whereWent, type MergedPr } from "./merged-elsewhere.ts";
import { mergedNow } from "./merged-work.ts";
import { waitingNotes, type OutsideMerges } from "./outside-merges.ts";
import type { StoryEnding } from "./story-ending.ts";
import { folderOffBranch, unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export interface MergedOutsideDeps {
  scan: (dir: string) => Promise<Scan | null>;
  settle: MergeSettle["settle"];
  ending: StoryEnding;
  git: MergeGit;
  outside?: Pick<OutsideMerges, "set">;
  gitCommand?: string;
  log: (message: string) => void;
}

export function createMergedOutside(deps: MergedOutsideDeps) {
  const { scan: scanDir, settle, ending, git, outside, gitCommand, log } = deps;

  /**
   * Settles story `id`, whose PR is `pr`; the branch that was merged into when it isn't the feature's, else nothing.
   * `judge` runs just before it settles, while the story's folder still has its card: what CI said of `pr` (BUG-131),
   * which `pr` then has.
   */
  return async function merged(
    dir: string,
    id: string,
    pr: MergedPr,
    judge?: () => Promise<unknown>,
  ): Promise<string | undefined> {
    if (ending.endingOf(dir, id) !== null) return undefined;
    const scan = await scanDir(dir);
    const owned = ownedIn(scan, id)?.owned;
    const into = featureBranchOf(scan, owned?.card);
    const remote = await githubRemote(dir, gitCommand);
    if (!scan || !owned || !into || !remote) return undefined;
    // Merged or abandoned here since the poller's own scan.
    if (isMerged(owned.card) || stageCategory(owned.card.status, scan.collected.config) === null) return undefined;
    const waits = (folder: string, branch: string, why: string) =>
      outside?.set(dir, scan, owned.card, { folder, branch, notes: waitingNotes(why), waits: true });
    const { owner } = owned;
    const off = owner.kind === "worktree" ? null : await folderOffBranch(scan, id);
    // Not judged by a PR whose base GitHub didn't give.
    const commit = pr.base === undefined ? null : pr.head;
    const went = await whereWent(git, scan.collected.paths.top, remote.name, into, pr, commit);
    if (went === "unknown") {
      log(`${id}'s PR was merged on GitHub, but whether ${into} has its work couldn't be read. Trying again.`);
      return undefined;
    }
    const own = owner.kind === "worktree" ? owner : off;
    if (went !== "arrived" && own) {
      const notes = [PR_STAGE_COPY.mergedElsewhere(went.elsewhere), OUTSIDE_COPY.elsewhereNext];
      await outside?.set(dir, scan, owned.card, {
        folder: own.path,
        branch: own.branch,
        notes,
        waits: true,
        pr: pr.url,
      });
      return went.elsewhere;
    }
    if (owner.kind !== "worktree") {
      const why = off && (await unfinishedRefusal(id, off.path));
      if (why) await waits(off.path, off.branch, why);
      return undefined;
    }
    const held = scan.collected.git.trees.find((t) => t.branch === into)?.path;
    if (held !== undefined && isMissing(held)) {
      await waits(held, into, folderMissing(held, scan.collected.paths.top));
      return undefined;
    }
    try {
      const { remains, left } = await ending.hold(dir, id, "merge", async () => {
        await judge?.();
        return settle(dir, id, into, remote, mergedNow(pr));
      });
      for (const note of remains) log(`${id} merged on GitHub: ${note}`);
      if (left) await outside?.set(dir, scan, owned.card, left);
    } catch (err) {
      log(`${id} merged on GitHub, but couldn't be settled: ${errorMessage(err)}`);
    }
    return undefined;
  };
}
