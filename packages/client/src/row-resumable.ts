/**
 * Whether Resume applies to a row of the Work list. In a file of its own: the preload loads `work-list.ts`, and may not
 * load all of work-format, which brings `yaml` (STORY-41).
 */
import { canResume } from "@featra/work-format";
import type { StoryRow } from "@featra/work-format/work-list";

/**
 * Whether Resume applies to `row`, whose session is `stalled` or not: the one rule for its row and its session. A merged
 * story's session is history: nothing resumes it (STORY-12). Nor one only shown, whose folder can't be read (BUG-157).
 */
export const rowResumable = (row: StoryRow, stalled: boolean) =>
  !row.merged && !row.unread && canResume(row.stopped, stalled, row.tone);
