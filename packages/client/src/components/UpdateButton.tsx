import { useEffect, useRef } from "react";
import { RESTART_COPY, UPDATE_COPY } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";
import { focusedElement } from "../utils/dom.ts";
import { UpdateNotice } from "./UpdateNotice.tsx";

/** Focus is nowhere: the element that had it went away. */
const fellToPage = () => {
  const el = focusedElement();
  return el === null || el === document.body;
};

/**
 * The title bar's Restart to update (STORY-89): shown once an update has downloaded. Featra never restarts on its own;
 * this click installs the update and reopens Featra on the new version, asking first when agents are working
 * (STORY-91). While the restart waits for them to finish, the bar says so, with a Cancel. Where Featra doesn't install
 * updates (macOS until it is signed), the bar says a newer release is out instead, with its Download link (STORY-92).
 */
export function UpdateButton({ restart }: { restart: RestartToUpdate }) {
  const { state, waiting } = restart;
  const cancelButton = useRef<HTMLButtonElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const wasWaiting = useRef(waiting);
  // The wait starts from the prompt, which goes: focus moves to Cancel restart. When the wait ends, focus moves back to
  // Restart to update only if it was on the Cancel that went (it falls to the page), never away from where it is.
  useEffect(() => {
    if (wasWaiting.current === waiting) return;
    wasWaiting.current = waiting;
    if (waiting) cancelButton.current?.focus();
    else if (fellToPage()) restartButton.current?.focus();
  }, [waiting]);
  if (state.kind === "available") return <UpdateNotice update={state} />;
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
