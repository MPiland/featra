import { useCallback, useRef, type ReactNode } from "react";
import { KNOWLEDGE_INBOX_COPY } from "@featra/work-format";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import { CARD_COPY, type CardBridge, type CardView } from "../../card-pane.ts";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import type { MenuNode } from "../../menu.ts";
import { BrowserButton } from "../browser/BrowserButton.tsx";
import { MenuButton } from "../controls/MenuButton.tsx";
import { ChevronDownIcon } from "../icons.tsx";
import { AcceptStory } from "./AcceptStory.tsx";
import { DesignReview } from "./DesignReview.tsx";
import { KnowledgeChanges } from "./KnowledgeChanges.tsx";
import { useKnowledgeReview } from "./KnowledgeReview.tsx";
import { PreviewStory } from "./PreviewStory.tsx";
import { MergeStory } from "./MergeStory.tsx";
import { useAbandon } from "./AbandonStory.tsx";
import { ReviewButton } from "./ReviewButton.tsx";
import { SendBack } from "./SendBack.tsx";
import { StoryAgent } from "./story-agents.tsx";
import { useAction } from "./useAction.ts";

export interface CardStageActionsProps {
  work: CardBridge;
  dir: string;
  id: string;
  view: CardView;
  readOnly: boolean;
  /** The card went away (a story abandoned and discarded), with what couldn't be removed. */
  onDiscarded: (remains: string[]) => void;
  /** A draft's review and a feature's Start, which keep their own groups inside the bar, after its main action. */
  children?: ReactNode;
}

/**
 * The card's one action bar (STORY-79): the stage's main action first (a story's Accept, or Merge; a draft's Approve; a
 * feature's Start), then the secondary ones (Send back, a story's Start, Preview, Browser, a feature's review screen),
 * then More, which holds Hold and Abandon. Each action keeps its own behaviour and confirmation; Abandon's question and
 * a refusal show under the bar, and focus comes back to More. A story's design review (STORY-73) stays a block of its
 * own below.
 */
export function CardStageActions({ work, dir, id, view, readOnly, onDiscarded, children }: CardStageActionsProps) {
  const isStory = view.type === "story";
  // Accept where the card can be edited, and on a bug whose feature's branch has no checkout, which it commits onto.
  const accepting = view.awaiting === true && (!readOnly || view.acceptOnBranch === true);
  // The hand-in's waiting knowledge changes, ticked and reworded here, go with Accept (STORY-98).
  const knowledge = useKnowledgeReview(id, accepting ? view.review : undefined);
  const moreRef = useRef<HTMLSpanElement>(null);
  const hold = useAction();
  const focusMore = useCallback(() => moreRef.current?.querySelector("button")?.focus(), []);
  const abandon = useAbandon({
    id,
    actions: {
      check: (story) => work.abandonCheck(dir, story),
      abandon: (story, keep, token) => work.abandonStory(dir, story, keep, token),
    },
    onDiscarded,
    focusBack: focusMore,
  });
  const ends = isStory && (!readOnly || view.abandonable === true);
  const more: MenuNode[] = [];
  if (ends && view.held !== undefined) {
    const held = view.held;
    more.push({
      kind: "check",
      id: `${id}-hold`,
      label: MERGE_COPY.hold,
      checked: held,
      disabled: hold.busy,
      onSelect: () => void hold.run(() => work.holdStory(dir, id, !held)),
    });
  }
  if (ends && view.abandonable === true)
    more.push({
      kind: "item",
      id: `${id}-abandon`,
      label: EVIDENCE_COPY.abandon,
      danger: true,
      disabled: abandon.busy,
      onSelect: abandon.ask,
    });
  return (
    <>
      <div
        className="draft-actions card-actions card-action-bar"
        role="group"
        aria-label={EVIDENCE_COPY.actions}
        data-actions="card"
      >
        {accepting && (
          <AcceptStory
            key={`accept-${id}`}
            id={id}
            sendBack={view.type !== "bug"}
            actions={{
              accept: (story) => work.acceptStory(dir, story, knowledge.review),
              sendBack: (story, reason, addCriterion) => work.sendBackStory(dir, story, reason, addCriterion),
            }}
          />
        )}
        {/* Accepted, then its checks failed (STORY-98): Send back clears the Accept so the session can fix it. */}
        {view.sendBack === true && !readOnly && (
          <SendBack
            criterion
            size="sm"
            name={CARD_COPY.sendBackOf(id)}
            unavailable={null}
            onSend={(reason, addCriterion) => work.sendBackStory(dir, id, reason, addCriterion)}
          />
        )}
        {/* Kept once merged, when the card is read-only wherever its feature's branch isn't open: it says what stayed. */}
        {isStory && (
          <MergeStory
            key={`merge-${id}`}
            id={id}
            mergeable={ends && view.mergeable === true}
            merged={view.mergedInto !== undefined}
            besideAccept={accepting}
            merge={(story) => work.mergeStory(dir, story)}
          />
        )}
        {children}
        {/* A story's Start; its agent, model and Session are on the line under the title. */}
        {isStory && <StoryAgent id={id} part="start" />}
        {view.preview && (
          <PreviewStory key={`preview-${id}`} id={id} preview={(story) => work.previewStory(dir, story)} />
        )}
        {view.browser && <BrowserButton id={id} />}
        {/* A feature is approved and merged on its review screen (STORY-70): its card links there. */}
        {view.type === "feature" && <ReviewButton id={id} status={view.status} />}
        {more.length > 0 && (
          <span ref={moreRef} className="card-more">
            <MenuButton
              id={`${id}-more`}
              label={EVIDENCE_COPY.moreOf(id)}
              nodes={more}
              className="card-more-button"
              menuClassName="card-more-menu"
              variant="secondary"
              words
            >
              {EVIDENCE_COPY.more}
              <ChevronDownIcon />
            </MenuButton>
          </span>
        )}
      </div>
      {hold.error && (
        <p className="card-error" role="alert">
          {hold.error}
        </p>
      )}
      {abandon.panel}
      {view.awaiting === true && view.knowledge && <KnowledgeChanges id={id} groups={view.knowledge} />}
      {knowledge.panel}
      {view.inboxWaits !== undefined && (
        <p className="meta knowledge-inbox-waits">{KNOWLEDGE_INBOX_COPY.bugWaits(view.inboxWaits)}</p>
      )}
      {view.designReview && (
        <div className="draft-actions card-actions" data-actions="card">
          <DesignReview
            key={`design-${id}`}
            id={id}
            review={view.designReview}
            actions={
              readOnly
                ? undefined
                : {
                    clear: (story) => work.clearDesignReview(dir, story),
                    sendBack: (story, reason, addCriterion) => work.sendBackStory(dir, story, reason, addCriterion),
                  }
            }
          />
        </div>
      )}
    </>
  );
}
