import { useState } from "react";
import { agentsFinished, RESTART_COPY } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import { Dialog } from "./Dialog.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";

/**
 * Restart to update with agents at work (STORY-91): says how many are working, and offers to restart anyway or once
 * they finish. Cancel, the safe choice, has focus first; Escape cancels. The count follows the server as agents finish;
 * once none is working it says so, and offers Restart now. A count the server can't give keeps the last one.
 */
export function RestartPrompt({ restart, onClose }: { restart: RestartToUpdate; onClose: () => void }) {
  const [working, setWorking] = useState(restart.working ?? 0);
  if (restart.working !== null && restart.working > 0 && restart.working !== working) setWorking(restart.working);
  const finished = agentsFinished(restart.working);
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
        finished ? (
          <Button variant="primary" onClick={choose(restart.anyway)}>
            {RESTART_COPY.now}
          </Button>
        ) : (
          <>
            <Button variant="danger" onClick={choose(restart.anyway)}>
              {RESTART_COPY.anyway}
            </Button>
            <Button variant="primary" onClick={choose(restart.whenDone)}>
              {RESTART_COPY.whenDone(working)}
            </Button>
          </>
        )
      }
    >
      <p>{finished ? RESTART_COPY.finished : RESTART_COPY.working(working)}</p>
    </Dialog>
  );
}
