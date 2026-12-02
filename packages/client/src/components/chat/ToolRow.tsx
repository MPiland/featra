import { useState } from "react";
import type { ApprovalAnswer } from "@featra/work-format/approvals";
import type { ChatItem } from "@featra/work-format/chat";
import type { ToolRun } from "@featra/work-format/tool-runs";
import { CHAT_COPY, toolHead, toolMark } from "../../chats.ts";
import { ApprovalPrompt, showInput } from "./ApprovalPrompt.tsx";

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

/**
 * One tool call: collapsed to what it did, in words (STORY-81); open, the raw tool name, its input and result. A call
 * waiting on the user's approval shows its input and the choices inline.
 */
export function ToolRow({
  item,
  onAnswer,
}: {
  item: ToolItem;
  onAnswer: (tool: string, answer: ApprovalAnswer) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const failed = item.result?.isError === true;
  const mark = toolMark(item);
  const head = toolHead(item);
  const pending = item.approval?.status === "pending" ? item.approval : null;
  const asks = pending !== null;
  return (
    <div className={["chat-tool", failed || item.denied ? "bad" : "", asks ? "asks" : ""].filter(Boolean).join(" ")}>
      <button
        type="button"
        className="chat-tool-head"
        data-control="disclosure"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="chat-tool-name">{head.name}</span>
        {head.summary && <span className="chat-tool-summary">{head.summary}</span>}
        {mark && <span className="chat-tool-mark">{mark}</span>}
      </button>
      {item.denied && item.reason && <p className="chat-tool-reason">{item.reason}</p>}
      {pending && (
        <ApprovalPrompt
          name={item.name}
          input={item.input}
          forChat={pending.forChat}
          covers={pending.covers ?? null}
          story={pending.story ?? null}
          subagent={pending.subagent ?? null}
          onAnswer={(answer) => onAnswer(item.id, answer)}
        />
      )}
      {open && (
        <div className="chat-tool-body">
          <h3>{CHAT_COPY.tool}</h3>
          <pre>{item.name}</pre>
          <h3>{CHAT_COPY.input}</h3>
          <pre>{showInput(item.input)}</pre>
          <h3>{CHAT_COPY.result}</h3>
          <pre>{item.result ? item.result.output : CHAT_COPY.noResult}</pre>
        </div>
      )}
    </div>
  );
}

/** Finished calls of one kind in a row (STORY-81): one line that counts them, opening to each call's own row. */
export function ToolRunRow({
  run,
  onAnswer,
}: {
  run: ToolRun;
  onAnswer: (tool: string, answer: ApprovalAnswer) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="chat-tool chat-tool-run">
      <button
        type="button"
        className="chat-tool-head"
        data-control="disclosure"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="chat-tool-name">{run.label}</span>
      </button>
      {open && (
        <div className="chat-tool-body">
          {run.items.map((item) => (
            <ToolRow key={item.key} item={item} onAnswer={onAnswer} />
          ))}
        </div>
      )}
    </div>
  );
}
