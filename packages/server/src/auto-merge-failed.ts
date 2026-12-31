/**
 * What follows an auto-merge that didn't happen (STORY-60), which does what Merge does: on a conflict nothing merges,
 * the story goes back to its first active stage and its session gets the files. A refusal that is the story's own at its
 * commit (`StoryRefusal`: a conflict, work left uncommitted, or its PR) is told to the Dev Lead as a "not merged" notice
 * and recorded on the card with its commit (`not-merged`), and with the feature branch's tip for a conflict. Its card and
 * session show it, and the story isn't tried again while it stands, even after a restart: until its checks settle on
 * another commit, or, for a conflict, the feature branch moves. Any other refusal is a race or a passing failure: it is
 * logged, nothing is told or recorded, and the story is tried again on a timer too, as nothing seen by auto-merge changes
 * when GitHub answers (BUG-92), a merge in the story's folder is cancelled (BUG-98), the rest of its files are back
 * (BUG-118) or git can read the project again (BUG-97). For a folder, or a PR whose base was changed on GitHub (BUG-104),
 * the Dev Lead is told once for each reason and commit, also over restarts, and nothing is recorded on the card, where it
 * would stand; but files that stay missing are, while the story is still tried (`MERGE_WAITS`, BUG-118). Anything else
 * thrown is a bug, and is only logged.
 */
import { MERGE_WAITS, notMergedSummary } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { AutoMergeDeps } from "./auto-merge.ts";
import type { KnownStories } from "./auto-merge-known.ts";
import type { Candidate } from "./auto-merge-ready.ts";
import { tellLead } from "./merge-request.ts";
import type { MergeRetry } from "./merge-retry.ts";
import { BaseWait, FolderWait, MergeWait } from "./merge-route.ts";
import type { TriedAt } from "./not-merged-record.ts";
import { loggedError } from "./plain-error.ts";
import { IncompleteWait, StoryRefusal } from "./story-refusal.ts";

/** A try that failed. */
interface Failed {
  /** The Dev Lead that started the story. */
  lead: string | null;
  err: unknown;
  /** Whether the try saw every file of the story's commit in its folder. */
  whole: boolean;
  /** Has the story tried again at the same commits. Whether auto-merge still follows its project. */
  again: () => boolean;
}

export function createMergeFailed(
  { chats, record, log }: Pick<AutoMergeDeps, "chats" | "record" | "log">,
  waits: MergeRetry,
  remembered: Pick<KnownStories, "waiting">,
) {
  const saved = (dir: string, id: string, where: TriedAt, reason: string | null) =>
    record(dir, id, where, reason).catch((e: unknown) =>
      log(`${id}'s card couldn't record that it didn't merge on its own: ${loggedError(e)}`),
    );

  const tell = (lead: string, story: Candidate, why: string) => {
    const summary = notMergedSummary(story.into, why);
    tellLead(chats, log, lead, { story: story.id, outcome: "not merged", summary });
  };

  /**
   * Says on `story`'s card that files of its commit stay missing from its folder, which someone may really have deleted
   * (BUG-118), and takes that off once a try saw its folder `whole`. While its folder is missing, or in the middle of
   * something git hasn't finished, nothing is written there.
   */
  async function noteMissing(dir: string, story: Candidate, err: ApiError, whole: boolean) {
    if (story.head === null || story.off) return;
    const where = { head: story.head, tip: MERGE_WAITS };
    if (err instanceof IncompleteWait) {
      if (waits.lasts(dir, story.id, story.head)) await saved(dir, story.id, where, err.message);
    } else if (story.refusal?.tip === MERGE_WAITS && whole) {
      await saved(dir, story.id, where, null);
    }
  }

  /** `story`'s merge waits for what `err` says, and is tried again later. */
  async function waiting(dir: string, story: Candidate, { lead, whole }: Failed, err: ApiError) {
    // Said once for each reason, and tried again later by Featra itself: no scan may follow once what stopped it has
    // passed (BUG-97). One that waits for its folder may wait for good, as after a merge that conflicted, so the Dev
    // Lead is told too (BUG-98), and so may one whose PR someone pointed at another branch (BUG-104).
    const why = err instanceof MergeWait ? err : { message: err.message, retrying: err.message, passes: true };
    // It has no folder at all, or its folder is back: nothing to say, and the next try or scan tells which.
    const quiet = story.off && !(err instanceof MergeWait);
    if (waits.stopped(dir, story.id, why, story.head, whole) && !quiet) {
      log(`${story.id} didn't merge on its own: ${why.retrying}`);
      const told = err instanceof FolderWait ? err.forAgent : err instanceof BaseWait ? err.retrying : null;
      if (told !== null && lead && (await remembered.waiting(dir, story, why.retrying))) tell(lead, story, told);
    }
    await noteMissing(dir, story, err, whole);
  }

  /** A merge of `story` that failed. */
  return async function failed(dir: string, story: Candidate, tried: Failed): Promise<void> {
    const { err, lead } = tried;
    // Right after a wait for its folder, a file may be only partly back: changes there are final at the next try (BUG-118).
    const arriving =
      err instanceof StoryRefusal && err.kind === "dirty" && waits.waitedForFolder(dir, story.id, story.head);
    if (err instanceof ApiError && (arriving || !(err instanceof StoryRefusal))) {
      // Nothing is tried again once the project is removed or auto-merge has closed: no timer is left behind.
      if (tried.again()) await waiting(dir, story, tried, err);
      return;
    }
    // Its folder is back: it is tried as the scan has it now, which says this.
    if (story.off && err instanceof StoryRefusal) return;
    waits.answered(dir);
    log(`${story.id} didn't merge on its own: ${loggedError(err)}`);
    if (!(err instanceof StoryRefusal)) return;
    if (lead) tell(lead, story, err.forAgent ?? err.reason);
    if (story.head === null) return;
    const conflict = err.kind === "conflict" || err.kind === "conflictUnknown";
    const where = conflict && story.tip !== null ? { head: story.head, tip: story.tip } : { head: story.head };
    await saved(dir, story.id, where, err.reason);
  };
}
