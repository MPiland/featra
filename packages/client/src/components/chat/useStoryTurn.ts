import { useEffect, useState } from "react";
import { canResume } from "@featra/work-format";
import { CHAT_MESSAGES } from "@featra/work-format/chat-events";
import { sessionEnded } from "@featra/work-format/session-ended";
import { storyRows, type WorkBridge } from "../../work-list.ts";
import { useWorkList } from "../work/useWorkList.ts";
import type { ChatViewProps, OpenChat } from "./ChatView.tsx";

/**
 * Why the chat takes no message, as the server would refuse one (STORY-101), or null: a subagent, a chat whose history
 * is gone, and the session of a story that has ended. Waiting for an agent at work refuses nothing for good.
 */
export function messageRefused(
  chat: OpenChat,
  gone: boolean,
  story: { merged: boolean; cancelled: boolean } | undefined,
): string | null {
  if (chat.subagent) return CHAT_MESSAGES.subagent;
  if (gone) return CHAT_MESSAGES.gone;
  return chat.story && story ? sessionEnded(chat.story, story) : null;
}

/**
 * What a story session's header needs of its story (STORY-53): whether it is Stopped, whether Resume applies, and
 * whether the session waits for a slot. Undefined for any other chat, which watches neither the Work list nor the chat list.
 */
export function useStoryTurn(work: WorkBridge, { chats, chat, dir }: Pick<ChatViewProps, "chats" | "chat" | "dir">) {
  const story = chat.story ?? null;
  const [summary, setSummary] = useState<{ queued: boolean; stalled: boolean }>({ queued: false, stalled: false });
  useEffect(() => {
    if (story === null) return undefined;
    return chats.list(dir, (update) => {
      const mine = update.list.chats.find((c) => c.id === chat.id);
      setSummary({ queued: mine?.queued === true, stalled: mine?.stalled === true });
    });
  }, [chats, dir, chat.id, story]);
  const update = useWorkList(work, story === null ? null : dir);
  const row = update ? storyRows(update.list).find((s) => s.id === story) : undefined;
  if (story === null) return undefined;
  const stopped = row?.stopped === true;
  return {
    stopped,
    // A merged story's session is history: nothing resumes it (STORY-12).
    resumable: row !== undefined && !row.merged && canResume(stopped, summary.stalled, row.tone),
    queued: summary.queued,
    awaiting: row?.awaiting === true,
    reviewFirst: row?.review === true,
    mergeable: row?.mergeable === true,
    merged: row?.merged === true,
    cancelled: row?.tone === "cancelled",
    notMerged: row?.notMerged ?? null,
  };
}
