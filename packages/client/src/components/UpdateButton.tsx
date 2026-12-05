import { useEffect, useState } from "react";
import { NO_UPDATE, UPDATE_COPY, type UpdateState, type UpdatesBridge } from "../updates.ts";
import { Button } from "./controls/Button.tsx";

/** The update's state as the host reports it: what it says now, then each change. */
function useUpdateState(updates: UpdatesBridge | undefined): UpdateState {
  const [state, setState] = useState<UpdateState>(NO_UPDATE);
  useEffect(() => {
    if (!updates) return () => {};
    let pushed = false;
    let live = true;
    const off = updates.onState((next) => {
      pushed = true;
      setState(next);
    });
    void updates.state().then((now) => {
      // A change pushed while the first answer was on its way is newer.
      if (live && !pushed) setState(now);
    });
    return () => {
      live = false;
      off();
    };
  }, [updates]);
  return state;
}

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
