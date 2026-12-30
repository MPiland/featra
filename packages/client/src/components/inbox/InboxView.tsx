import { useState } from "react";
import { ACTION_COPY, REQUEST_ACTION_TOOL } from "@featra/work-format/action-request";
import type { InboxItem, KnowledgeItem, OutsideItem, ReadyItem, StalledItem } from "@featra/work-format/inbox";
import { toolLabel } from "@featra/work-format/tool-label";
import { UAT_COPY } from "@featra/work-format/uat";
import type { ChatBridge } from "../../chats.ts";
import { CHAT_COPY } from "../../chats.ts";
import { INBOX_COPY, type InboxBridge } from "../../inbox.ts";
import type { ProjectRef } from "../../projects.ts";
import { ApprovalPrompt } from "../chat/ApprovalPrompt.tsx";
import { QuestionForm } from "../chat/QuestionCard.tsx";
import { Button } from "../controls/Button.tsx";
import { ViewIcon } from "../icons.tsx";
import { Page, PageEmpty, PageHeader } from "../Page.tsx";
import { KnowledgeInboxItem, type KnowledgeActions } from "./KnowledgeInboxItem.tsx";
import { OutsideInboxItem } from "./OutsideInboxItem.tsx";
import { StalledInboxItem, type TryStart } from "./StalledInboxItem.tsx";

type Answering = Pick<ChatBridge, "approve" | "answer">;

interface InboxViewProps {
  items: readonly InboxItem[];
  /** The known projects, to name the one each request is in. */
  projects: readonly ProjectRef[];
  /** Answers go through the chat's own bridge methods: the Inbox is not a second way to decide. */
  chats: Answering;
  onOpenChat: (chat: string, project?: string) => void;
  /** Features ready to test (STORY-93), and opening one's run in its project. */
  ready?: readonly ReadyItem[];
  onOpenRun?: (feature: string, project: string) => void;
  /** Features whose Tester couldn't start (BUG-66), and their Try again; listed only with it. */
  stalled?: readonly StalledItem[];
  onTryStart?: TryStart;
  /** Finished work's knowledge to review (STORY-99), and its Approve and Dismiss. */
  knowledge?: readonly KnowledgeItem[];
  knowledgeActions?: KnowledgeActions;
  /** What merges on GitHub outside Featra left to say (BUG-94), and its Dismiss; listed only with it. */
  outside?: readonly OutsideItem[];
  onDismissOutside?: InboxBridge["dismissOutside"];
  /** Opens the card such a merge is about, in its project (BUG-124). */
  onOpenCard?: (id: string, project: string) => void;
}

const NONE_READY: readonly ReadyItem[] = [];
const NONE_STALLED: readonly StalledItem[] = [];
const NO_KNOWLEDGE: readonly KnowledgeItem[] = [];
const NONE_OUTSIDE: readonly OutsideItem[] = [];

/** A project's name: the list's, else the last part of its folder. */
const projectName = (projects: readonly ProjectRef[], dir: string) =>
  projects.find((p) => p.dir === dir)?.name ?? dir.split(/[\\/]/).findLast(Boolean) ?? dir;

/** An agent's request to do something (STORY-68): the Inbox names it as such, not by its tool. */
const isActionRequest = (item: InboxItem) =>
  item.request.type === "approval" && item.request.name === REQUEST_ACTION_TOOL;

const inboxKind = (item: InboxItem) =>
  isActionRequest(item)
    ? ACTION_COPY.kind
    : item.request.type === "approval"
      ? INBOX_COPY.approval
      : INBOX_COPY.question;

function Request({ item, chats }: { item: InboxItem; chats: Answering }) {
  const { request } = item;
  return request.type === "approval" ? (
    <ApprovalPrompt
      name={request.name}
      input={request.input}
      forChat={request.forChat}
      covers={request.covers ?? null}
      subagent={request.subagent ?? null}
      onAnswer={(answer) => chats.approve(item.chat, request.id, answer)}
    />
  ) : (
    <>
      {request.subagent && <p className="meta">{CHAT_COPY.askedBySubagent(request.subagent)}</p>}
      <QuestionForm
        questions={request.questions}
        onAnswer={(answers) => chats.answer(item.chat, request.id, answers)}
      />
    </>
  );
}

/**
 * The Inbox (STORY-7): each approval or question that has waited past the Inbox wait, with its chat and card. A page
 * (STORY-80): its header, then the list, or a short line on what will come here.
 */
export function InboxView({
  items,
  projects,
  chats,
  onOpenChat,
  ready = NONE_READY,
  onOpenRun,
  stalled = NONE_STALLED,
  onTryStart,
  knowledge = NO_KNOWLEDGE,
  knowledgeActions,
  outside = NONE_OUTSIDE,
  onDismissOutside,
  onOpenCard,
}: InboxViewProps) {
  const shownKnowledge = knowledgeActions ? knowledge : NO_KNOWLEDGE;
  const shownStalled = onTryStart ? stalled : NONE_STALLED;
  const shownOutside = onDismissOutside ? outside : NONE_OUTSIDE;
  const total = items.length + ready.length + shownStalled.length + shownKnowledge.length + shownOutside.length;
  // What the last Approve did stays said, as its item goes once all its changes are written, till the next Inbox action.
  const [approved, setApproved] = useState<string | null>(null);
  const answering: Answering = {
    approve: (...args) => {
      setApproved(null);
      return chats.approve(...args);
    },
    answer: (...args) => {
      setApproved(null);
      return chats.answer(...args);
    },
  };
  return (
    <Page className="inbox" labelledBy="inbox-title">
      <PageHeader
        id="inbox-title"
        title={INBOX_COPY.title}
        description={total > 0 ? INBOX_COPY.count(total) : undefined}
      />
      <p className="inbox-approved" role="status">
        {approved}
      </p>
      {total === 0 ? (
        <PageEmpty icon={<ViewIcon view="inbox" size={24} />} title={INBOX_COPY.empty} help={INBOX_COPY.emptyHelp} />
      ) : (
        <section aria-label={INBOX_COPY.list}>
          <ul className="inbox-list">
            {ready.map((r) => (
              <li key={`ready:${r.project}:${r.feature}`} className="inbox-item" data-ready={r.feature}>
                <div className="inbox-head">
                  <span className="inbox-kind">{UAT_COPY.inboxReady(r.feature)}</span>
                  <span className="inbox-tool">{r.title}</span>
                  {onOpenRun && (
                    <Button className="inbox-chat" onClick={() => onOpenRun(r.feature, r.project)}>
                      {UAT_COPY.openRun}
                    </Button>
                  )}
                  <span className="inbox-project">{projectName(projects, r.project)}</span>
                </div>
              </li>
            ))}
            {onTryStart &&
              shownStalled.map((s) => (
                <StalledInboxItem
                  key={`stalled:${s.project}:${s.feature}`}
                  item={s}
                  project={projectName(projects, s.project)}
                  onTryAgain={onTryStart}
                />
              ))}
            {onDismissOutside &&
              shownOutside.map((o) => (
                <OutsideInboxItem
                  key={`outside:${o.project}:${o.story}`}
                  item={o}
                  project={projectName(projects, o.project)}
                  onDismiss={onDismissOutside}
                  onOpenCard={onOpenCard}
                />
              ))}
            {knowledgeActions &&
              shownKnowledge.map((k) => (
                <KnowledgeInboxItem
                  key={`knowledge:${k.project}:${k.card}`}
                  item={k}
                  project={projectName(projects, k.project)}
                  actions={knowledgeActions}
                  onApproved={setApproved}
                />
              ))}
            {items.map((item) => (
              <li key={`${item.chat}:${item.request.id}`} className="inbox-item" data-chat={item.chat}>
                <div className="inbox-head">
                  <span className="inbox-kind">{inboxKind(item)}</span>
                  {item.request.type === "approval" && !isActionRequest(item) && (
                    <span className="inbox-tool">{toolLabel(item.request.name, item.request.input).ask}</span>
                  )}
                  <Button className="inbox-chat" onClick={() => onOpenChat(item.chat, item.project)}>
                    {item.chatName}
                  </Button>
                  {item.project && <span className="inbox-project">{projectName(projects, item.project)}</span>}
                  {item.card && <span className="inbox-card">{item.card}</span>}
                </div>
                <Request item={item} chats={answering} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
