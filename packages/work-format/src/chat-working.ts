/** Which chats count as working agents (STORY-91): the chat list's own rule, for Restart to update. */
import type { ChatSummary } from "./chat-list.ts";
import { isRecord } from "./utils/guards.ts";

/**
 * Whether the chat's agent is working: its turn is running, or it is Queued, waiting for a story slot to start on its
 * own. A chat waiting on an approval or a question in the middle of a turn is still working; one waiting on the user's
 * reply or stopped is not.
 */
export const isWorking = (chat: ChatSummary): boolean => chat.running || chat.queued === true;

/** How many agents are working among `chats` (STORY-91: what Restart to update warns about). */
export const workingAgents = (chats: Iterable<ChatSummary>): number => [...chats].filter(isWorking).length;

/** What `chat.working` answers and pushes: how many agents are working across every open project. */
export interface WorkingAgents {
  count: number;
}

/** A working count read from the socket; anything malformed is none working. */
export function normalizeWorking(raw: unknown): WorkingAgents {
  const n = isRecord(raw) ? raw.count : undefined;
  return { count: typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0 };
}
