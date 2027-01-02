/**
 * The services that read for a screen or a message, and write nothing: what stories changed, what a chat's folder did,
 * and whether a story's session has ended.
 */
import type { AllowedProjects } from "./allowed-projects.ts";
import { createFolderChanges, type FolderChangesDeps } from "./folder-changes.ts";
import { createReviewDiffs } from "./review-diffs.ts";
import { storyEndedIn } from "./story-stop.ts";
import type { WorkWatches } from "./work-watch.ts";

interface ReadsDeps extends Pick<FolderChangesDeps, "chats" | "timers" | "log" | "gitCommand"> {
  watches: WorkWatches;
  allowed: AllowedProjects;
}

export function createServiceReads({ watches, allowed, chats, timers, log, gitCommand }: ReadsDeps) {
  return {
    /** What each story of a feature changed, for its review screen; a read re-pushes it (STORY-69). */
    diffs: createReviewDiffs({ changed: (dir) => watches.repush(dir), log, gitCommand }),
    /** What the folder of a chat changed, followed while the Changes pane shows it (STORY-26). */
    folders: createFolderChanges({ watches, chats, timers, isOpen: allowed.has, log, gitCommand }),
    /**
     * Why a story's session takes no message any more (STORY-101), by the cards as they are now, as message_session
     * does.
     */
    ended: storyEndedIn(watches.read),
  };
}
