import { UPDATE_COPY, type UpdatesBridge } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import { useUpdateState } from "./useUpdates.ts";

/**
 * The title bar's Restart to update (STORY-89): shown once an update has downloaded. Featra never restarts on its own;
 * this click installs the update and reopens Featra on the new version.
 */
export function UpdateButton({ updates }: { updates: UpdatesBridge | undefined }) {
  const state = useUpdateState(updates);
  if (!updates || state.kind !== "ready") return null;
  return (
    <span className="tb-update" data-actions="update">
      <Button variant="primary" size="sm" tip={UPDATE_COPY.ready(state.version)} onClick={() => updates.install()}>
        {UPDATE_COPY.restart}
      </Button>
    </span>
  );
}
