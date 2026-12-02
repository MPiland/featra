import { useEffect, useState } from "react";
import type { Inbox, InboxRequest } from "@featra/work-format/inbox";
import type { InboxBridge } from "../../inbox.ts";

/** A question a chat waits on: the agent's own event, as the chat and the Inbox hold it. */
export type PendingQuestion = Extract<InboxRequest, { type: "question" }>;

const NONE: ReadonlyMap<string, PendingQuestion> = new Map();

/** Each chat's oldest open question in `inbox`; approvals are left out (STORY-86: a tool approval is not a question). */
export function questionsByChat(inbox: Inbox): ReadonlyMap<string, PendingQuestion> {
  const byChat = new Map<string, PendingQuestion>();
  for (const { chat, request } of inbox.items) {
    if (request.type === "question" && !byChat.has(chat)) byChat.set(chat, request);
  }
  return byChat;
}

/**
 * The questions the project's chats wait on now, by chat (STORY-86, ADR 0057): the Inbox's own watch at no wait, so
 * the chat list reads the same requests the Inbox and the chat do. Watched only while `on` (a chat in the list waits
 * on a question); empty otherwise.
 */
export function usePendingQuestions(
  inbox: InboxBridge,
  dir: string | null,
  on: boolean,
): ReadonlyMap<string, PendingQuestion> {
  const [heard, setHeard] = useState<{ dir: string; questions: ReadonlyMap<string, PendingQuestion> } | null>(null);
  useEffect(() => {
    if (!dir || !on) return undefined;
    let live = true;
    const stop = inbox.watch(dir, 0, (update) => {
      if (live) setHeard({ dir, questions: questionsByChat(update.inbox) });
    });
    return () => {
      live = false;
      stop();
      // What this watch heard is out of date once it stops: a later watch starts from its own answer.
      setHeard(null);
    };
  }, [inbox, dir, on]);
  return on && heard && heard.dir === dir ? heard.questions : NONE;
}
