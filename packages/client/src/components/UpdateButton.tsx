import { RESTART_COPY, UPDATE_COPY } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";

/**
 * The title bar's Restart to update (STORY-89): shown once an update has downloaded. Featra never restarts on its own;
 * this click installs the update and reopens Featra on the new version, asking first when agents are working
 * (STORY-91). While the restart waits for them to finish, the bar says so, with a Cancel.
 */
export function UpdateButton({ restart }: { restart: RestartToUpdate }) {
  const { state } = restart;
  if (state.kind !== "ready") return null;
  return (
    <span className="tb-update" data-actions="update">
      {restart.waiting ? (
        <>
          <span className="tb-update-wait" role="status">
            {RESTART_COPY.waiting}
          </span>
          <Button variant="ghost" size="sm" label={RESTART_COPY.cancelLabel} onClick={restart.cancel}>
            {RESTART_COPY.cancel}
          </Button>
        </>
      ) : (
        <Button variant="primary" size="sm" tip={UPDATE_COPY.ready(state.version)} onClick={restart.request}>
          {UPDATE_COPY.restart}
        </Button>
      )}
    </span>
  );
}
