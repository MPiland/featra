import { useEffect, useState } from "react";
import { NO_UPDATE, type UpdateCheck, type UpdatesBridge, type UpdateState } from "../updates.ts";

/** Something main answers when asked and then pushes each change of. */
interface Feed<T> {
  ask: (updates: UpdatesBridge) => Promise<T>;
  listen: (updates: UpdatesBridge, listener: (value: T) => void) => () => void;
}

/** The value as main answers it, then each change it pushes; `initial` until then, and where there is no host. */
function useFed<T>(feed: Feed<T>, initial: T, updates: UpdatesBridge | undefined): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    if (!updates) return () => {};
    let pushed = false;
    let live = true;
    const off = feed.listen(updates, (next) => {
      pushed = true;
      setValue(next);
    });
    void feed.ask(updates).then((now) => {
      // A change pushed while the first answer was on its way is newer.
      if (live && !pushed) setValue(now);
    });
    return () => {
      live = false;
      off();
    };
  }, [feed, updates]);
  return value;
}

const STATE: Feed<UpdateState> = {
  ask: (u) => u.state(),
  listen: (u, l) => u.onState(l),
};

/** Asking starts a check, or joins the one running (STORY-90). */
const CHECK: Feed<UpdateCheck> = {
  ask: (u) => u.check(),
  listen: (u, l) => u.onCheck(l),
};

const CHECKING: UpdateCheck = { kind: "checking" };
const UNAVAILABLE: UpdateCheck = { kind: "unavailable" };

/** The update's state as the host reports it: what it says now, then each change (STORY-89). */
export const useUpdateState = (updates: UpdatesBridge | undefined): UpdateState => useFed(STATE, NO_UPDATE, updates);

/** Checks for updates once, as the caller mounts, and follows that check (STORY-90). */
export const useUpdateCheck = (updates: UpdatesBridge | undefined): UpdateCheck =>
  useFed(CHECK, updates ? CHECKING : UNAVAILABLE, updates);
