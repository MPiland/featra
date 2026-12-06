/**
 * How many agents are working across every open project (STORY-91): what Restart to update warns about and waits on.
 * An agent is working by the chat list's own rule (`isWorking`), so the count always matches what the rows show.
 */
import { workingAgents, type ChatSummary } from "@featra/work-format";
import { tellAll } from "./chat-list-watch.ts";

export function createWorkingWatch(rows: () => Iterable<ChatSummary>, log: (message: string) => void) {
  const listeners = new Set<(count: number) => void>();
  const count = () => workingAgents(rows());
  let last: number | null = null;
  return {
    /** The count now, and each new count to `listener` until `stop`. */
    watch(listener: (count: number) => void) {
      listeners.add(listener);
      last = count();
      return { count: last, stop: () => void listeners.delete(listener) };
    },
    /** A row may have changed: tells the watchers when the count did. */
    changed() {
      if (listeners.size === 0) return;
      const now = count();
      if (now === last) return;
      last = now;
      tellAll(listeners, now, log);
    },
    clear: () => listeners.clear(),
  };
}
