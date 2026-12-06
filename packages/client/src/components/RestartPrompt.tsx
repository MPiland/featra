import { useState } from "react";
import { RESTART_COPY } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import { Dialog } from "./Dialog.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";

/**
 * Restart to update with agents at work (STORY-91): says how many are working, and offers to restart anyway or once
 * they finish. Cancel, the safe choice, has focus first; Escape cancels. The count follows the server as agents finish,
 * and keeps the last one when the last agent finishes while it is open.
 */
export function RestartPrompt({ restart, onClose }: { restart: RestartToUpdate; onClose: () => void }) {
  const [working, setWorking] = useState(restart.working ?? 0);
  if (restart.working !== null && restart.working > 0 && restart.working !== working) setWorking(restart.working);
  const choose = (then: () => void) => () => {
    onClose();
    then();
  };
  return (
    <Dialog
      title={RESTART_COPY.title}
      closeLabel={RESTART_COPY.cancel}
      onClose={onClose}
      actions={
        <>
          <Button variant="danger" onClick={choose(restart.anyway)}>
            {RESTART_COPY.anyway}
          </Button>
          <Button variant="primary" onClick={choose(restart.whenDone)}>
            {RESTART_COPY.whenDone(working)}
          </Button>
        </>
      }
    >
      <p>{RESTART_COPY.working(working)}</p>
    </Dialog>
  );
}
