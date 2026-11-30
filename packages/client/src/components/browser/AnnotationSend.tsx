import { useContext, useId, useState } from "react";
import type { ChatSummary } from "@featra/work-format/chat-list";
import type { WorkList } from "@featra/work-format/work-list";
import { SEND_COPY, sendChoices, sendTarget } from "../../annotation-send.ts";
import type { AnnotateBridge } from "../../annotations.ts";
import { ComposerDraftsContext, draftSend } from "../chat/composer-drafts.ts";
import { Button } from "../controls/Button.tsx";
import { Dropdown } from "../controls/Dropdown.tsx";

/** What Send needs from the pane's host: the project's Work list and chats, and a way to open a chat. */
export interface SendTo {
  list: WorkList | undefined;
  chats: readonly ChatSummary[];
  openChat: (chat: string) => void;
}

/**
 * Send (STORY-76): the chat the annotations go to, tied to what the pane previews until the user picks another, and
 * Send, which takes the pane's annotations (clearing them from the page), drafts them into that chat's composer and
 * opens the chat. Nothing reaches the agent until the user sends the draft.
 */
export function AnnotationSend(props: {
  host: Pick<AnnotateBridge, "takeAnnotations">;
  pageKey: string;
  /** The story or feature the pane previews. */
  id: string;
  sendTo: SendTo;
  /** False while there is nothing to send yet (a pick still being captured counts as something coming). */
  ready: boolean;
}) {
  const { host, pageKey, id, sendTo, ready } = props;
  const drafts = useContext(ComposerDraftsContext);
  const [picked, setPicked] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useId();
  const choices = sendChoices(sendTo.chats);
  const tied = sendTarget(id, sendTo.list, sendTo.chats);
  const chosen = picked && choices.some((c) => c.id === picked) ? picked : tied;

  async function send() {
    if (!chosen || !drafts) return;
    setSending(true);
    setError(null);
    try {
      if (await draftSend(drafts, chosen, (first) => host.takeAnnotations(pageKey, first))) sendTo.openChat(chosen);
    } catch {
      setError(SEND_COPY.failed);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="annotation-send" data-actions="send">
      <label className="annotation-send-to" id={`${field}-label`} htmlFor={field}>
        {SEND_COPY.sendTo}
      </label>
      {/* The page's view hides while the list is open (BrowserViewport), so the list isn't drawn under it. */}
      <Dropdown
        id={field}
        labelledBy={`${field}-label`}
        name={SEND_COPY.sendTo}
        value={chosen ?? ""}
        onChange={(value) => setPicked(value || null)}
        options={[
          ...(chosen ? [] : [{ value: "", label: SEND_COPY.choose }]),
          ...choices.map((c) => ({ value: c.id, label: c.label })),
        ]}
      />
      <Button variant="primary" disabled={!ready || !chosen || !drafts || sending} onClick={() => void send()}>
        {SEND_COPY.send}
      </Button>
      {error && (
        <p className="card-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
