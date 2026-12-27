import { useState } from "react";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import type { MergeResult } from "../../card-pane.ts";
import { useAction } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/** What Merge calls: the story's id. */
export type MergeAction = (id: string) => Promise<MergeResult>;

/** A merge as it runs, its refusal, and what it couldn't remove. */
export function useMergeRun() {
  const action = useAction();
  const [remains, setRemains] = useState<string[]>([]);
  return { action, remains, setRemains };
}

export type MergeRun = ReturnType<typeof useMergeRun>;

/**
 * Merge for a Verified story (STORY-12), beside Accept and Send back: in its card pane, its Work row and its session,
 * from the same state. The user's own action, with no confirmation. A refusal or conflict shows in one sentence next to
 * the button, which stays, and goes once the story is `merged` some other way; once merged, what couldn't be removed is
 * said in its place.
 *
 * What it says is held in `run`: its own, unless the card pane holds it, so it outlives a card that goes for a moment
 * (BUG-112).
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
  run?: MergeRun;
}) {
  const own = useMergeRun();
  const { id, mergeable, merged = false, merge, besideAccept = false } = props;
  const { action, remains, setRemains } = props.run ?? own;
  const { busy, error: refusal, run } = action;
  const error = merged ? null : refusal;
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
