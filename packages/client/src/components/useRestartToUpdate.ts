import { useEffect, useRef, useState } from "react";
import type { ChatBridge } from "../chats.ts";
import { agentsFinished, restartAsks, type UpdatesBridge, type UpdateState } from "../updates.ts";
import { useUpdateState } from "./useUpdates.ts";

/** Restart to update, wherever it is clicked (STORY-91): what the title bar and Check for Updates share. */
export interface RestartToUpdate {
  /** Where the update stands (STORY-89): the button shows only when one is ready. */
  state: UpdateState;
  /** How many agents are working now; null until the server says. */
  working: number | null;
  /** Restart to update: installs now when no agent is working, else asks first (`ask`). */
  request: () => void;
  /** Restart anyway: installs now, stopping the agents at work. */
  anyway: () => void;
  /** Restart when they finish: installs once no agent is working. */
  whenDone: () => void;
  /** Waiting for the agents to finish, to restart. */
  waiting: boolean;
  /** Stops waiting: nothing restarts. */
  cancel: () => void;
}

/**
 * The one way Restart to update goes (STORY-91). With no agent working it installs straight away (STORY-89); with
 * agents at work `ask` shows the prompt, whose Restart when they finish waits until the server counts none working.
 * The wait ends with the update: one that is no longer ready (its download was cleared) never installs later unasked.
 */
export function useRestartToUpdate(
  updates: UpdatesBridge | undefined,
  chats: ChatBridge,
  ask: () => void,
): RestartToUpdate {
  const state = useUpdateState(updates);
  const [working, setWorking] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(false);
  const ready = updates !== undefined && state.kind === "ready";
  if (waiting && !ready) setWaiting(false);

  // The restart a wait will make once the count reaches 0: none unless waiting on an update that is ready.
  const restartWhenDone = useRef<(() => void) | null>(null);
  useEffect(() => {
    restartWhenDone.current =
      waiting && ready
        ? () => {
            setWaiting(false);
            updates?.install();
          }
        : null;
  });
  useEffect(
    () =>
      chats.working((count) => {
        setWorking(count);
        if (!agentsFinished(count)) return;
        const restart = restartWhenDone.current;
        restartWhenDone.current = null;
        restart?.();
      }),
    [chats],
  );

  return {
    state,
    working,
    request: () => (restartAsks(working) ? ask() : updates?.install()),
    anyway: () => updates?.install(),
    // The agents may have finished while the prompt was open: then it restarts now.
    whenDone: () => (agentsFinished(working) ? updates?.install() : setWaiting(ready)),
    waiting,
    cancel: () => setWaiting(false),
  };
}
