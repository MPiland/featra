/**
 * A story's PR merged on GitHub outside Featra (STORY-12, ADR 0034), which the PR poller found: the story settles as a
 * merge Featra made does, and what couldn't be removed is an Inbox item (BUG-94), as there was no click to answer.
 * While something unfinished in its folder has taken the folder off the story's branch, git keeps the card that isn't
 * committed there, so nothing is settled: the item says what the story waits for, and the poller comes back (BUG-100).
 */
import { errorMessage, isMerged, stageCategory } from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { githubRemote } from "./github-detect.ts";
import { featureBranchOf, type MergeSettle } from "./merge-settle.ts";
import { waitingNotes, type OutsideMerges } from "./outside-merges.ts";
import type { StoryEnding } from "./story-ending.ts";
import { folderOffBranch, unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export interface MergedOutsideDeps {
  scan: (dir: string) => Promise<Scan | null>;
  settle: MergeSettle["settle"];
  ending: StoryEnding;
  outside?: Pick<OutsideMerges, "set">;
  gitCommand?: string;
  log: (message: string) => void;
}

export function createMergedOutside({ scan: scanDir, settle, ending, outside, gitCommand, log }: MergedOutsideDeps) {
  return async function merged(dir: string, id: string): Promise<void> {
    if (ending.endingOf(dir, id) !== null) return;
    const scan = await scanDir(dir);
    const owned = ownedIn(scan, id)?.owned;
    const into = featureBranchOf(scan, owned?.card);
    const remote = await githubRemote(dir, gitCommand);
    if (!scan || !owned || !into || !remote) return;
    // Merged or abandoned here since the poller's own scan.
    if (isMerged(owned.card) || stageCategory(owned.card.status, scan.collected.config) === null) return;
    if (owned.owner.kind !== "worktree") {
      const off = await folderOffBranch(scan, id);
      const why = off && (await unfinishedRefusal(id, off.path));
      if (why)
        await outside?.set(dir, scan, owned.card, {
          folder: off.path,
          branch: off.branch,
          notes: waitingNotes(why),
          waits: true,
        });
      return;
    }
    try {
      const { remains, left } = await ending.hold(dir, id, "merge", () => settle(dir, id, into, remote));
      for (const note of remains) log(`${id} merged on GitHub: ${note}`);
      if (left) await outside?.set(dir, scan, owned.card, left);
    } catch (err) {
      log(`${id} merged on GitHub, but couldn't be settled: ${errorMessage(err)}`);
    }
  };
}
