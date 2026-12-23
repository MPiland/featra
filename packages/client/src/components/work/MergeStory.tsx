import { useState } from "react";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import type { MergeResult } from "../../card-pane.ts";
import { useAction } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/** What Merge calls: the story's id. */
export type MergeAction = (id: string) => Promise<MergeResult>;

/**
 * Merge for a Verified story (STORY-12), beside Accept and Send back: in its card pane, its Work row and its session,
 * from the same state. The user's own action, with no confirmation. A refusal or conflict shows in one sentence next to
 * the button, which stays, and goes once the story is `merged` some other way; once merged, what couldn't be removed is
 * said in its place.
 *
 * It is its group's primary action (STORY-78), unless Accept is offered too: the story then waits on the user's
 * acceptance, which stays the one primary, and Merge is secondary beside it.
 */
export function MergeStory(props: {
  id: string;
  mergeable: boolean;
  merged?: boolean;
  merge: MergeAction;
  besideAccept?: boolean;
}) {
  const { id, mergeable, merged = false, merge, besideAccept = false } = props;
  const { busy, error: refusal, run } = useAction();
  const error = merged ? null : refusal;
  const [remains, setRemains] = useState<string[]>([]);
  if (!mergeable && !busy && !error && remains.length === 0) return null;
  const go = async () => {
    const result = await merge(id);
    if (result.ok) setRemains(result.remains);
    return result;
  };
  return (
    <span className="story-action">
      {(mergeable || busy) && (
        <Button
          variant={besideAccept ? "secondary" : "primary"}
          size="sm"
          disabled={busy}
          label={`${MERGE_COPY.merge} ${id}`}
          onClick={() => void run(go)}
        >
          {busy ? MERGE_COPY.merging : MERGE_COPY.merge}
        </Button>
      )}
      {error && (
        <span className="card-error" role="alert">
          {error}
        </span>
      )}
      {remains.length > 0 && (
        <span className="meta" role="status">
          {remains.join(" ")}
        </span>
      )}
    </span>
  );
}
