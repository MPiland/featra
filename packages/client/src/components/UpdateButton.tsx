import { useEffect, useRef } from "react";
import { RESTART_COPY, UPDATE_COPY } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";

/**
 * The title bar's Restart to update (STORY-89): shown once an update has downloaded. Featra never restarts on its own;
 * this click installs the update and reopens Featra on the new version, asking first when agents are working
 * (STORY-91). While the restart waits for them to finish, the bar says so, with a Cancel.
 */
export function UpdateButton({ restart }: { restart: RestartToUpdate }) {
  const { state, waiting } = restart;
  const cancelButton = useRef<HTMLButtonElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const wasWaiting = useRef(waiting);
  // The button clicked goes away as the wait starts or is cancelled: focus moves to the one that takes its place.
  useEffect(() => {
    if (wasWaiting.current === waiting) return;
    wasWaiting.current = waiting;
    (waiting ? cancelButton : restartButton).current?.focus();
  }, [waiting]);
  if (state.kind !== "ready") return null;
  return (
    <span className="tb-update" data-actions="update">
      {/* The live region is there, empty, before the wait starts, so its words are announced. */}
      <span className="tb-update-wait" aria-live="polite" role={waiting ? "status" : undefined}>
        {waiting ? RESTART_COPY.waiting : ""}
      </span>
      {waiting ? (
        <Button ref={cancelButton} variant="ghost" size="sm" label={RESTART_COPY.cancelLabel} onClick={restart.cancel}>
          {RESTART_COPY.cancel}
        </Button>
      ) : (
        <Button
          ref={restartButton}
          variant="primary"
          size="sm"
          tip={UPDATE_COPY.ready(state.version)}
          onClick={restart.request}
        >
          {UPDATE_COPY.restart}
        </Button>
      )}
    </span>
  );
}
