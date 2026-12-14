import { useEffect, useRef, useState } from "react";
import { KNOWLEDGE_INBOX_COPY } from "@featra/work-format";
import type { InboxBridge, KnowledgeItem } from "../../inbox.ts";
import { Button } from "../controls/Button.tsx";
import { ConfirmAsk } from "../work/ConfirmAsk.tsx";
import { useKnowledgeReview } from "../work/KnowledgeReview.tsx";

export type KnowledgeActions = Pick<InboxBridge, "approveKnowledge" | "dismissKnowledge">;

interface KnowledgeInboxItemProps {
  item: KnowledgeItem;
  /** The project's name, as the Inbox shows it. */
  project: string;
  actions: KnowledgeActions;
  /**
   * What a done Approve said, for the Inbox to show, and keep showing once the item has gone; null as the user next
   * acts on it (Approve or Dismiss), which clears what was said.
   */
  onApproved: (text: string | null) => void;
}

/** What Approve said: its count, then how far ahead of GitHub that left the branch, when it did. */
const approvedText = (r: { written: number; unfit: number; note?: string }) =>
  [KNOWLEDGE_INBOX_COPY.approved(r.written, r.unfit), r.note].filter(Boolean).join(" ");

/**
 * A merged story's knowledge to review in the Inbox (STORY-99): the Accept view's review of its waiting changes, then
 * Approve, which writes those kept, as reworded, and Dismiss, which drops them all once confirmed. A change Approve
 * couldn't write stays, saying why, and the item with it. Its ids name the project and card, as the all-projects Inbox
 * can list the same card id twice.
 */
export function KnowledgeInboxItem({ item, project, actions, onApproved }: KnowledgeInboxItemProps) {
  const { review, panel } = useKnowledgeReview(`inbox-${encodeURIComponent(item.project)}-${item.card}`, item.changes);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dismissButton = useRef<HTMLButtonElement>(null);
  // Closing the question, or a refused Dismiss, puts focus back on Dismiss once it is on again.
  const back = useRef(false);
  useEffect(() => {
    if (asking || busy || !back.current) return;
    back.current = false;
    dismissButton.current?.focus();
  }, [asking, busy]);

  async function run(work: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const done = await work();
    setBusy(false);
    setError(done.ok ? null : done.error);
  }
  const approve = () =>
    run(async () => {
      onApproved(null);
      const r = await actions.approveKnowledge(item.project, item.card, review ?? []);
      if (r.ok) onApproved(approvedText(r));
      return r;
    });
  const closeAsk = () => {
    back.current = true;
    setAsking(false);
  };
  const dismiss = () =>
    run(async () => {
      back.current = true;
      setAsking(false);
      const r = await actions.dismissKnowledge(item.project, item.card);
      return r;
    });

  return (
    <li className="inbox-item" data-knowledge={item.card}>
      <div className="inbox-head">
        <span className="inbox-kind">{KNOWLEDGE_INBOX_COPY.kind}</span>
        <span className="inbox-tool">{item.title}</span>
        <span className="inbox-project">{project}</span>
        <span className="inbox-card">{item.card}</span>
      </div>
      {panel}
      {asking ? (
        <ConfirmAsk
          label={KNOWLEDGE_INBOX_COPY.dismissLabel(item.card)}
          cancel={KNOWLEDGE_INBOX_COPY.cancel}
          onCancel={closeAsk}
          actions={
            <Button variant="danger" aria-disabled={busy} onClick={() => void dismiss()}>
              {KNOWLEDGE_INBOX_COPY.dismiss}
            </Button>
          }
        >
          <p>{KNOWLEDGE_INBOX_COPY.confirmDismiss(item.card)}</p>
        </ConfirmAsk>
      ) : (
        <div className="inbox-actions" data-actions="inbox">
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            label={KNOWLEDGE_INBOX_COPY.approveLabel(item.card)}
            onClick={() => void approve()}
          >
            {KNOWLEDGE_INBOX_COPY.approve}
          </Button>
          <Button
            ref={dismissButton}
            variant="ghost"
            size="sm"
            disabled={busy}
            label={KNOWLEDGE_INBOX_COPY.dismissLabel(item.card)}
            onClick={() => {
              onApproved(null);
              setAsking(true);
            }}
          >
            {KNOWLEDGE_INBOX_COPY.dismiss}
          </Button>
        </div>
      )}
      {error && (
        <p className="card-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
