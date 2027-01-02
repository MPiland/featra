/**
 * The user's Approve of a feature (STORY-70, ADR 0037): the review screen's one click that accepts and merges, once
 * every story and bug under it is Done or Cancelled. It merges the feature with the Accept carried in the Done card, so
 * nothing is committed to the branch between judging the merge and making it; the Approve is kept (feature-approvals)
 * until the merge settles. When the merge doesn't happen, the Accept is recorded on the branch all the same: the user
 * approved, and Merge to main is then the retry. It is a commit there also where the branch is checked out (BUG-68), so
 * removing that checkout doesn't lose it. Two exceptions record nothing there: a merge refused because the checks
 * still run (BUG-63), where Approve is offered again once they pass, and one GitHub took but hasn't made yet, as behind
 * a merge queue, or didn't say what came of (BUG-113), which settles with the kept Approve.
 */
import {
  featureAcceptRefusal,
  FEATURE_END_MESSAGES,
  serializeCard,
  toIso,
  withFeatureAccepted,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { awayFor, ownedIn } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import { countedCards } from "./counted-cards.ts";
import { commitFeature, needLook, type WriteRefused } from "./feature-look.ts";
import type { FeatureMerge } from "./feature-merge.ts";
import { AcceptOnly, ChecksStillRunning } from "./feature-merge-notes.ts";
import type { MergeGit } from "./merge-git.ts";
import { AskedWait } from "./merge-route.ts";
import type { Scan } from "./work-scan.ts";

export interface FeatureAcceptDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  lane: CardLane;
  now: () => Date;
  merges: Pick<FeatureMerge, "merge" | "isMerging">;
  /** Keeps the user's Approve of a finished feature, before it goes on to its merge; false when it was kept already. */
  approving: (dir: string, scan: Scan, id: string) => Promise<boolean>;
  /** Drops the Approve this click kept: its merge was refused because the checks still run. */
  withdrawn: (dir: string, scan: Scan, id: string) => Promise<void>;
  log: (message: string) => void;
}

/** Why feature `id`, in `scan`, can't be accepted; null when it can. */
export function acceptRefusal(scan: Scan | null, id: string): string | null {
  if (!scan) return FEATURE_END_MESSAGES.gone;
  const away = awayFor(scan, id);
  if (away !== null) return away;
  return featureAcceptRefusal(ownedIn(scan, id)?.owned.card, id, countedCards(scan), scan.collected.config);
}

export function createFeatureAccept(deps: FeatureAcceptDeps) {
  const { scan: scanDir, read = scanDir, git, lane, now, merges, approving, withdrawn, log } = deps;

  /** Records the user's Accept on the feature branch, read fresh in the lane; `refused` as `commitFeature` takes it. */
  const record = (dir: string, id: string, refused?: WriteRefused) =>
    lane.exclusive(async () => {
      const fresh = await needLook(git, await read(dir), id);
      const why = acceptRefusal(fresh.scan, id);
      if (why !== null) throw new ApiError(why);
      const accepted = withFeatureAccepted(fresh.card, "user", toIso(now()));
      await commitFeature(git, fresh, serializeCard(accepted), `${id}: accepted`, refused);
    });

  return {
    /** The user's Approve: Accept and Merge to main in one; when the merge fails, the Accept stands and why is thrown. */
    async approve(dir: string, id: string): Promise<{ remains: string[] }> {
      const scan = await read(dir);
      const why = acceptRefusal(scan, id);
      if (why !== null || !scan) throw new ApiError(why ?? FEATURE_END_MESSAGES.gone);
      if (merges.isMerging(dir, id)) throw new ApiError(FEATURE_END_MESSAGES.merging(id));
      const added = await approving(dir, scan, id);
      try {
        return await merges.merge(dir, id, true);
      } catch (err) {
        // Checks still running is a wait, not a verdict (BUG-63): Approve stays the step, so no Accept is recorded, and
        // only what this click kept is dropped (an earlier Approve whose Accept couldn't be recorded stays).
        if (err instanceof ChecksStillRunning) {
          if (added) await withdrawn(dir, scan, id);
          throw err;
        }
        // GitHub took the merge (BUG-113), made or still to make: the kept Approve settles it then. A commit now would come
        // after what it merged, or change what is queued.
        if (err instanceof AskedWait) throw err;
        // The Accept was all there was to do (BUG-124): one that isn't recorded is the failure, and nothing is kept of it.
        if (err instanceof AcceptOnly) {
          if (added) await withdrawn(dir, scan, id);
          await record(dir, id, { moved: FEATURE_END_MESSAGES.approveMoved, busy: FEATURE_END_MESSAGES.approveBusy });
          throw err;
        }
        await record(dir, id).catch((e: unknown) =>
          log(`${id}'s Accept couldn't be recorded: ${e instanceof Error ? e.message : String(e)}`),
        );
        throw err;
      }
    },
  };
}
