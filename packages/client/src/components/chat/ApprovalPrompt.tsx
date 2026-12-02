import { useState } from "react";
import { actionAsk, REQUEST_ACTION_TOOL } from "@featra/work-format/action-request";
import type { ApprovalAnswer } from "@featra/work-format/approvals";
import { bugAsk, REPORT_BUG_TOOL } from "@featra/work-format/bug-copy";
import { REQUEST_MERGE_TOOL } from "@featra/work-format/merge-copy";
import { toolLabel } from "@featra/work-format/tool-label";
import { CHAT_COPY } from "../../chats.ts";
import { ActionRequestPrompt } from "./ActionRequestPrompt.tsx";
import { DenyWithReason } from "./DenyWithReason.tsx";
import { BugReportPrompt } from "./BugReportPrompt.tsx";
import { mergeAsk, MergeRequestPrompt } from "./MergeRequestPrompt.tsx";
import { Button } from "../controls/Button.tsx";

interface ApprovalPromptProps {
  name: string;
  input: unknown;
  /** Allow for this chat is offered: there is a rule for the call, and the agent didn't say it may only be allowed once. */
  forChat: boolean;
  /** What Allow for this chat covers, as its button's description. */
  covers: string | null;
  /** The story whose session asked, when this is the Dev Lead's copy of a story session's request (STORY-9). */
  story?: string | null;
  /** The subagent that asked, when one the session spawned did (STORY-55). */
  subagent?: string | null;
  /** Sends the answer; resolves with why it wasn't taken, or null. */
  onAnswer: (answer: ApprovalAnswer) => Promise<string | null>;
}

export const showInput = (input: unknown) => (typeof input === "string" ? input : JSON.stringify(input, null, 2));

/**
 * A tool call waiting on the user (STORY-45): its input, Allow, Allow for this chat and Deny, with an optional reason
 * for Deny that the agent is sent. Native controls in reading order, so Tab reaches each; Enter in the reason denies.
 */
export function ApprovalPrompt({
  name,
  input,
  forChat,
  covers,
  story = null,
  subagent = null,
  onAnswer,
}: ApprovalPromptProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(a: ApprovalAnswer) {
    if (busy) return;
    setBusy(true);
    const why = await onAnswer(a);
    setError(why);
    setBusy(false);
  }

  const merge = name === REQUEST_MERGE_TOOL ? mergeAsk(input) : null;
  if (merge) return <MergeRequestPrompt {...merge} onAnswer={onAnswer} />;
  const bug = name === REPORT_BUG_TOOL ? bugAsk(input) : null;
  if (bug) return <BugReportPrompt {...bug} onAnswer={onAnswer} />;
  const action = name === REQUEST_ACTION_TOOL ? actionAsk(input) : null;
  if (action) return <ActionRequestPrompt {...action} story={story} subagent={subagent} onAnswer={onAnswer} />;

  return (
    <div className="chat-approval" role="group" aria-label={CHAT_COPY.approveTool(toolLabel(name, input).ask)}>
      {story && <p className="meta">{CHAT_COPY.askedFor(story)}</p>}
      {subagent && <p className="meta">{CHAT_COPY.askedBySubagent(subagent)}</p>}
      <h3>{CHAT_COPY.input}</h3>
      <pre>{showInput(input)}</pre>
      <div className="chat-approval-actions" data-actions="prompt">
        <Button variant="primary" disabled={busy} onClick={() => void answer({ choice: "allow" })}>
          {CHAT_COPY.allow}
        </Button>
        {forChat && (
          <Button disabled={busy} title={covers ?? undefined} onClick={() => void answer({ choice: "allow-chat" })}>
            {CHAT_COPY.allowForChat}
          </Button>
        )}
        <DenyWithReason
          label={CHAT_COPY.denyReason}
          hint={CHAT_COPY.denyReasonHint}
          action={CHAT_COPY.deny}
          busy={busy}
          onDeny={(a) => void answer(a)}
        />
      </div>
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
