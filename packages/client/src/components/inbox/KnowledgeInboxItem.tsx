import { useState } from "react";
import { KNOWLEDGE_INBOX_COPY } from "@featra/work-format";
import type { InboxBridge, KnowledgeItem } from "../../inbox.ts";
import { Button } from "../controls/Button.tsx";
import { useKnowledgeReview } from "../work/KnowledgeReview.tsx";

export type KnowledgeActions = Pick<InboxBridge, "approveKnowledge" | "dismissKnowledge">;

interface KnowledgeInboxItemProps {
  item: KnowledgeItem;
  /** The project's name, as the Inbox shows it. */
  project: string;
  actions: KnowledgeActions;
}

/**
 * A finished story's or bug's knowledge to review in the Inbox (STORY-99): the Accept view's review of its waiting
 * changes, then Approve, which writes those kept, as reworded, and Dismiss, which drops them all. A change Approve
 * couldn't write stays, saying why, and the item with it.
 */
export function KnowledgeInboxItem({ item, project, actions }: KnowledgeInboxItemProps) {
  const { review, panel } = useKnowledgeReview(`inbox-${item.card}`, item.changes);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null);

  async function run(work: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>) {
    setBusy(true);
    setSaid(null);
    const done = await work();
    setBusy(false);
    setSaid(done.ok ? { error: false, text: done.text } : { error: true, text: done.error });
  }
  const approve = () =>
    run(async () => {
      const r = await actions.approveKnowledge(item.project, item.card, review ?? []);
      return r.ok ? { ok: true, text: KNOWLEDGE_INBOX_COPY.approved(r.written, r.unfit) } : r;
    });
  const dismiss = () =>
    run(async () => {
      const r = await actions.dismissKnowledge(item.project, item.card);
      return r.ok ? { ok: true, text: "" } : r;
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
      <div className="inbox-actions" data-actions="inbox">
        <Button variant="primary" size="sm" disabled={busy} onClick={() => void approve()}>
          {KNOWLEDGE_INBOX_COPY.approve}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void dismiss()}>
          {KNOWLEDGE_INBOX_COPY.dismiss}
        </Button>
        {said && !said.error && said.text && (
          <span className="inbox-note" role="status">
            {said.text}
          </span>
        )}
      </div>
      {said?.error && (
        <p className="card-error" role="alert">
          {said.text}
        </p>
      )}
    </li>
  );
}
