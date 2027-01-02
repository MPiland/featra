import { useEffect, useMemo, useRef } from "react";
import { cardCalls } from "@featra/work-format/app-calls";
import type { ApprovalAnswer } from "@featra/work-format/approvals";
import type { Answers } from "@featra/work-format/questions";
import type { ChatItem } from "@featra/work-format/chat";
import { assertNever } from "@featra/work-format/guards";
import { storyBrief } from "@featra/work-format/story-brief";
import { foldToolRuns } from "@featra/work-format/tool-runs";
import { CHAT_COPY, noticeText } from "../../chats.ts";
import { AgentReply } from "./AgentReply.tsx";
import { LogRow } from "./LogRow.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { StoryBrief } from "./StoryBrief.tsx";
import { ToolRow, ToolRunRow } from "./ToolRow.tsx";
import { UserMessage, type LoadImage } from "./UserMessage.tsx";
import { Button } from "../controls/Button.tsx";

/**
 * What the transcript offers: a new chat with the same role, for a chat whose history is gone, and the answers to a
 * tool request and to a question; and the screenshots sent with a message, to show (STORY-76).
 */
export interface TranscriptActions {
  onNewChat: () => void;
  onAnswer: (tool: string, answer: ApprovalAnswer) => Promise<string | null>;
  onAnswerQuestion: (tool: string, answers: Answers) => Promise<string | null>;
  onUndoLog: (entry: string) => Promise<string | null>;
  loadImage: LoadImage;
}

function Item({ item, actions }: { item: ChatItem; actions: TranscriptActions }) {
  switch (item.kind) {
    case "user": {
      const brief = storyBrief(item.text);
      if (brief) return <StoryBrief id={brief.id} title={brief.title} text={item.text} />;
      return (
        <UserMessage
          text={item.text}
          annotations={item.annotations}
          attachments={item.attachments}
          comments={item.comments}
          load={actions.loadImage}
        />
      );
    }
    case "assistant":
      return <AgentReply text={item.text} />;
    case "thinking":
      return (
        <details className="chat-think">
          <summary>{CHAT_COPY.thinking}</summary>
          <p>{item.text}</p>
        </details>
      );
    case "tool":
      return item.question ? (
        <QuestionCard item={item} onAnswer={actions.onAnswerQuestion} />
      ) : (
        <ToolRow item={item} onAnswer={actions.onAnswer} />
      );
    case "log":
      return <LogRow item={item} onUndo={actions.onUndoLog} />;
    case "notice":
      return (
        <p className={item.notice.type === "stopped" ? "chat-notice" : "chat-notice bad"} role="status">
          {noticeText(item.notice)}
          {item.notice.type === "gone" && <Button onClick={actions.onNewChat}>{CHAT_COPY.newChat}</Button>}
        </p>
      );
    default:
      return assertNever(item);
  }
}

/** The chat's messages, tool rows and notices, in the reading column (STORY-77), kept scrolled to the newest. */
export function Transcript({
  busy,
  items,
  running,
  actions,
}: {
  /** The chat's messages are still on their way. */
  busy: boolean;
  items: readonly ChatItem[];
  running: boolean;
  actions: TranscriptActions;
}) {
  const end = useRef<HTMLDivElement>(null);
  const last = items.at(-1);
  // An app card (request_action, request_merge, report_bug) says all the agent's own row for that call does. Finished
  // calls of one kind in a row read as one line (STORY-81).
  const shown = useMemo(() => {
    const hidden = cardCalls(items);
    return foldToolRuns(hidden.size === 0 ? items : items.filter((i) => i.kind !== "tool" || !hidden.has(i.id)));
  }, [items]);
  useEffect(() => {
    if (last) end.current?.scrollIntoView?.({ block: "end" });
  }, [last]);
  return (
    <div className="chat-log" role="log" aria-label={CHAT_COPY.transcript} aria-busy={busy}>
      <div className="chat-column">
        {shown.map((item) =>
          item.kind === "tools" ? (
            <ToolRunRow key={item.key} run={item} onAnswer={actions.onAnswer} />
          ) : (
            <Item key={item.key} item={item} actions={actions} />
          ),
        )}
        {running && <p className="chat-working">{CHAT_COPY.working}</p>}
        <div ref={end} />
      </div>
    </div>
  );
}
