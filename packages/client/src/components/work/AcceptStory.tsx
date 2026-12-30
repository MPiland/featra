import { CARD_COPY, type AcceptActions } from "../../card-pane.ts";
import { SendBack } from "./SendBack.tsx";
import { useAction } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/**
 * Accept and Send back for a story waiting in Acceptance (STORY-23): at the end of its session, in its card pane and in
 * its Work row, from the same state. Both are the user's own action; Accept has no confirmation. A refusal shows in one
 * sentence next to the button, which stays. Send back asks for a reason, and offers it as a new acceptance criterion.
 * A bug waiting in Acceptance (STORY-98) takes Accept only: it has no session to send it back to. So does a story merged
 * before its Accept (BUG-135): its work is in its feature already. While knowledge changes wait for review, Accept away from the card opens the card, where
 * they are reviewed and accepted (STORY-98).
 */
export function AcceptStory({
  id,
  actions,
  into,
  sendBack = true,
  review,
}: {
  id: string;
  actions: AcceptActions;
  /** False for a bug, which has no session to send it back to, and for a merged story, whose work is in its feature. */
  sendBack?: boolean;
  /** Opens the card to review the waiting knowledge changes: Accept does this instead, when given. */
  review?: (() => void) | undefined;
  /** Where Send back's form opens, when not beside the buttons (below the story's Work row). */
  into?: HTMLElement | null;
}) {
  const { busy, error, run } = useAction();
  return (
    <span className="story-action">
      <Button
        variant="primary"
        size="sm"
        disabled={busy}
        label={CARD_COPY.acceptOf(id)}
        onClick={review ?? (() => void run(() => actions.accept(id)))}
      >
        {CARD_COPY.accept}
      </Button>
      {error && (
        <span className="card-error" role="alert">
          {error}
        </span>
      )}
      {sendBack && (
        <SendBack
          criterion
          size="sm"
          into={into}
          name={CARD_COPY.sendBackOf(id)}
          unavailable={null}
          onSend={(reason, addCriterion) => actions.sendBack(id, reason, addCriterion)}
        />
      )}
    </span>
  );
}
