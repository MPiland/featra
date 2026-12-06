/**
 * How many agents are working across every open project (STORY-91): what Restart to update warns about and waits on.
 * A chat counts by the chat list's own rule (`isWorking`: its turn runs, or it is Queued), or while it holds work
 * Featra will start on its own (a Dev Lead with story notices still to send). A change is told once the moment's
 * changes are done (a microtask later), so a step between two states, such as a queued session that has left the queue
 * but not yet sent its first message, is never told as a count of its own.
 */
import { isWorking, type ChatSummary } from "@featra/work-format";
import { tellAll } from "./chat-list-watch.ts";

/** A chat as the count sees it: its row, and whether it holds work still to start. */
export interface WorkingChat {
  summary: ChatSummary;
  /** Work Featra will start in this chat on its own, such as notices waiting to be sent. */
  holdsWork: boolean;
}

export const countWorking = (chats: Iterable<WorkingChat>): number =>
  [...chats].filter((c) => isWorking(c.summary) || c.holdsWork).length;

export function createWorkingWatch(chats: () => Iterable<WorkingChat>, log: (message: string) => void) {
  const listeners = new Set<(count: number) => void>();
  const count = () => countWorking(chats());
  let last = 0;
  let scheduled = false;
  const tell = () => {
    scheduled = false;
    if (listeners.size === 0) return;
    const now = count();
    if (now === last) return;
    last = now;
    tellAll(listeners, now, log);
  };
  return {
    /** The count now, and each new count to `listener` until `stop`. */
    watch(listener: (count: number) => void) {
      if (listeners.size === 0) last = count();
      listeners.add(listener);
      return { count: count(), stop: () => void listeners.delete(listener) };
    },
    /** A chat may have changed: tells the watchers, once the moment's changes are done, when the count did. */
    changed() {
      if (listeners.size === 0 || scheduled) return;
      scheduled = true;
      queueMicrotask(tell);
    },
    clear: () => listeners.clear(),
  };
}
