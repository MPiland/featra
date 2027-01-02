import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import { CARD_COPY, type CardBridge, type CardEdit } from "../../card-pane.ts";
import { Dropdown } from "../controls/Dropdown.tsx";
import { InlineText } from "../controls/InlineText.tsx";
import { DraftReview } from "./DraftReview.tsx";
import { SendBack } from "./SendBack.tsx";
import { StartFeature } from "./StartFeature.tsx";
import { StoryChecks } from "./StoryChecks.tsx";
import { StoryPr } from "./StoryPr.tsx";
import { NotMerged } from "./NotMerged.tsx";
import { useAbandon } from "./AbandonStory.tsx";
import { CardStageActions } from "./CardStageActions.tsx";
import { useMergeRun } from "./MergeStory.tsx";
import { StoriesSection } from "./StoriesSection.tsx";
import { useAction } from "./useAction.ts";
import { useCard } from "./useCard.ts";
import { DockedAside } from "./DockedAside.tsx";
import type { EvidenceBridge } from "../../evidence.ts";
import { EvidenceContext } from "./AcEvidence.tsx";
import { AcSection, TaskSection, TextSection, type SaveEdit } from "./CardSections.tsx";
import { LadderStepper } from "./EvidenceLadder.tsx";
import { EvidenceWord } from "./EvidenceWord.tsx";
import { EvidenceGaps, gapOffers } from "./EvidenceGaps.tsx";
import { useGapRunners } from "./useGapRunners.ts";
import { StoryAgent } from "./story-agents.tsx";
import { CardUat } from "../uat/CardUat.tsx";

export interface CardPaneProps {
  work: CardBridge & EvidenceBridge;
  dir: string;
  id: string;
  paneId: string;
  /** In CSS px: chosen by the handle beside it, fitted to the work area. */
  width: number;
  onClose: () => void;
  /** Opens another card in the pane: a feature's stories, and the way back (STORY-49). Left out, they aren't offered. */
  onOpen?: (id: string) => void;
  /** The card this one was opened from, which a way back leads to. */
  openedFrom?: string;
  /** Take focus on open (default). A pane that opens beside a chat being typed in leaves it. */
  focusOnOpen?: boolean;
  /** Whether the project still has a chat. Send back is off for a draft whose chat is gone; default: it has. */
  hasChat?: (chat: string) => boolean;
  /** A way back out of the card, when it wasn't opened from another card: to a feature's progress (STORY-24). */
  back?: { label: string; go: () => void };
}

const anyChat = () => true;

// A null parent goes through the dropdown as "", since its values are strings.
const toChoice = (v: string | null) => v ?? "";
const fromChoice = (v: string) => (v === "" ? null : v);

/**
 * The docked card pane (ADR 0017): one card from its owner copy, beside the list. Text fields edit in place; status
 * and parent are chosen from what the rules allow, and every save goes to the owner copy. Escape closes it unless a
 * field or list inside is using Escape itself.
 */
export function CardPane({
  work,
  dir,
  id,
  paneId,
  width,
  onClose,
  onOpen,
  openedFrom,
  focusOnOpen = true,
  hasChat = anyChat,
  back,
}: CardPaneProps) {
  const card = useCard(work, dir, id);
  const pane = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  // What a discarded story left behind: the pane then stays open to say it (BUG-90).
  const [left, setLeft] = useState<string[]>([]);
  // A draft's Approve and Reject, held here so they outlive their buttons (BUG-31).
  const review = useAction();
  const focusPane = useCallback(() => pane.current?.focus(), []);
  const gapRun = useGapRunners(work, dir, id, focusPane);
  const reviewAlert = useRef<HTMLParagraphElement>(null);
  const { view, setView } = card;
  const evidence = useMemo(() => ({ dir, work, revision: view }), [dir, work, view]);
  // A failure that comes when the buttons are gone (the card isn't a draft just now) takes focus itself, in the commit
  // that shows it.
  useLayoutEffect(() => {
    if (review.error && !pane.current?.contains(document.activeElement)) reviewAlert.current?.focus();
  }, [review.error]);
  // The question had focus and went with the card; focus the user has moved elsewhere since stays there.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (left.length > 0 && (at === document.body || pane.current?.contains(at))) pane.current?.focus();
  }, [left]);

  const send = async (edit: CardEdit) => {
    // An edit moves on from a failed Approve or Reject: its message goes.
    review.clear();
    const r = await work.updateCard(dir, id, edit);
    if (r.view) setView(r.view);
    return r;
  };
  const save: SaveEdit = async (edit, pick) => {
    const r = await send(edit);
    if (r.ok) return null;
    return { error: r.error, current: r.view ? pick(r.view) : (edit.from ?? "") };
  };
  const move = async (edit: CardEdit) => {
    if (edit.from === edit.to) return;
    const r = await send(edit);
    setError(r.ok ? null : r.error);
  };
  const discarded = (remains: string[]) => {
    if (remains.length === 0) onClose();
    else setLeft(remains);
  };
  // Held here, not with the buttons: the card can go for a moment while they run, and what they answer is still said
  // (BUG-112).
  const moreRef = useRef<HTMLSpanElement>(null);
  const focusMore = useCallback(() => moreRef.current?.querySelector("button")?.focus(), []);
  const merge = useMergeRun();
  const abandon = useAbandon({
    id,
    actions: {
      check: (story) => work.abandonCheck(dir, story),
      abandon: (story, keep, token) => work.abandonStory(dir, story, keep, token),
    },
    onDiscarded: discarded,
    focusBack: focusMore,
  });
  let body;
  if (left.length > 0) body = <p className="meta">{CARD_COPY.gone}</p>;
  else if (!view) body = <p className="meta">{card.loading ? CARD_COPY.loading : CARD_COPY.gone}</p>;
  else {
    const readOnly = view.readOnly !== null;
    // A merged story or a bug moves on to Acceptance from here, though nothing else of it is edited (BUG-136, BUG-146).
    const movable = view.moveOnBranch === true && view.statusOptions.length > 1;
    // A feature's end acts on its branch wherever it is: its checks and PR aren't edits to its card.
    const feature = view.type === "feature";
    const status = view.statusOptions.find((o) => o.value === view.status)?.label ?? view.status;
    // A read-only card's gaps come with only the actions that work there, such as Mark done anyway.
    const offers = gapOffers(view.gaps, gapRun.runners);
    body = (
      <>
        <div className="card-head">
          <InlineText
            label={CARD_COPY.title}
            value={view.title}
            className="card-title"
            readOnly={readOnly}
            nowLabel={CARD_COPY.now}
            onSave={(to, from) => save({ field: "title", from, to }, (v) => v.title)}
          />
          {/* Who works on it: its agent and model, its Session and Stop, on a line under the title, not in the bar. */}
          {view.type === "story" && <StoryAgent id={id} part="agent" />}
          <LadderStepper ladder={view.ladder} />
          <EvidenceGaps gaps={view.gaps} runners={gapRun.runners} />
          {/* Its properties, one row each: the name in a label column, the value (or its control) beside it. */}
          <div className="card-props">
            <span className="card-prop-name" aria-hidden={!readOnly || movable}>
              {CARD_COPY.status}
            </span>
            <span className="card-prop-status">
              {readOnly && !movable ? (
                <span className="card-prop-value">{status}</span>
              ) : (
                <Dropdown
                  compact
                  name={CARD_COPY.status}
                  value={view.status}
                  options={view.statusOptions.map((o) => ({ value: toChoice(o.value), label: o.label }))}
                  onChange={(to) => void move({ field: "status", from: view.status, to })}
                />
              )}
              {/* Held back from auto-merge (STORY-61): said beside the stage, as on the story's row. */}
              {view.held && <EvidenceWord word={MERGE_COPY.held} className="meta card-held" />}
            </span>
            {view.parentOptions.length > 0 && !readOnly && (
              <>
                <span className="card-prop-name" aria-hidden="true">
                  {CARD_COPY.parent}
                </span>
                <Dropdown
                  compact
                  name={CARD_COPY.parent}
                  value={toChoice(view.parent)}
                  options={view.parentOptions.map((o) => ({ value: toChoice(o.value), label: o.label }))}
                  onChange={(to) => void move({ field: "parent", from: view.parent, to: fromChoice(to) })}
                />
              </>
            )}
          </div>
          {view.notMerged && <NotMerged reason={view.notMerged} />}
          {view.mergedInto && (
            <p className="meta">
              {view.mergedNext
                ? MERGE_COPY.mergedInReview(view.mergedInto, view.mergedNext, view.evidence.accepted)
                : MERGE_COPY.mergedInto(view.mergedInto)}
            </p>
          )}
          {!view.mergedInto && view.mergedNext && (
            <p className="meta">{MERGE_COPY.nextStep(view.mergedNext, view.evidence.accepted)}</p>
          )}
          {/* Where the feature stands at UAT, and its run (STORY-93). */}
          {view.uat && <CardUat id={id} uat={view.uat} closed={view.unread} />}
          <p className="meta">{view.readOnly ?? CARD_COPY.owner(view.owner)}</p>
          <CardStageActions
            work={work}
            dir={dir}
            id={id}
            view={view}
            readOnly={readOnly}
            abandon={abandon}
            merge={merge}
            moreRef={moreRef}
          >
            {view.draftChat && !readOnly && (
              <>
                <DraftReview
                  key={`review-${id}`}
                  id={id}
                  stories={view.draftStories ?? view.stories.length}
                  onApprove={() => work.approve(dir, id)}
                  onReject={() => work.reject(dir, id)}
                  onRejected={onClose}
                  action={review}
                />
                <SendBack
                  key={id}
                  unavailable={hasChat(view.draftChat) ? null : CARD_COPY.sendBackGone}
                  onSend={(reason) => {
                    review.clear();
                    return work.sendBack(dir, id, reason);
                  }}
                />
              </>
            )}
            {view.startable && (
              <StartFeature key={`start-${id}`} onStart={() => work.start(dir, id)} onStarted={focusPane} />
            )}
          </CardStageActions>
          {/* Outside the bar: it shows even when the card stopped being a draft while Approve ran (BUG-31). */}
          {review.error && (
            <p ref={reviewAlert} className="card-error" role="alert" tabIndex={-1}>
              {review.error}
            </p>
          )}
          {error && (
            <p className="card-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <TextSection
          view={view}
          save={save}
          field="description"
          title={CARD_COPY.story}
          placeholder={CARD_COPY.storyEmpty}
        />
        {onOpen && <StoriesSection stories={view.stories} onOpen={onOpen} />}
        {view.checks && (
          <StoryChecks
            checks={view.checks}
            // A feature's checks and a bug's run on its branch wherever it is (STORY-100), so a read-only card offers them.
            // Not one only shown, whose folder is missing (BUG-157).
            readOnly={view.unread === true || (readOnly && !feature && view.type !== "bug")}
            onRerun={() => (feature ? work.rerunFeatureChecks(dir, id) : work.rerunChecks(dir, id))}
            action={gapRun.checks}
            offer={!offers.has("run-checks")}
          />
        )}
        <AcSection view={view} save={save} />
        <TaskSection view={view} save={save} />
        <TextSection view={view} save={save} field="notes" title={CARD_COPY.notes} placeholder={CARD_COPY.notesEmpty} />
        <StoryPr
          view={view}
          onCreate={() => (feature ? work.createFeaturePr(dir, id) : work.createPr(dir, id))}
          action={gapRun.pr}
          offer={!offers.has("create-pr")}
        />
      </>
    );
  }

  // Mounted once per card (keyed by id), so focus moves in each time a story is opened.
  return (
    <DockedAside
      paneId={paneId}
      paneRef={pane}
      label={CARD_COPY.pane(id)}
      id={id}
      width={width}
      busy={card.loading}
      focusOnOpen={focusOnOpen}
      closeLabel={CARD_COPY.close}
      onClose={onClose}
      actions={
        onOpen && openedFrom ? (
          <button type="button" className="card-link" data-control="link" onClick={() => onOpen(openedFrom)}>
            {CARD_COPY.backTo(openedFrom)}
          </button>
        ) : (
          back && (
            <button type="button" className="card-link" data-control="link" onClick={back.go}>
              {back.label}
            </button>
          )
        )
      }
    >
      {card.error && (
        <p className="card-error" role="alert">
          {card.error}
        </p>
      )}
      <EvidenceContext.Provider value={evidence}>
        <div className="card-body">
          {body}
          {/* There before its words are, so a screen reader announces them. */}
          <p aria-live="polite" role={left[0] && "status"} className={left[0] ? undefined : "sr-only"}>
            {left.join(" ")}
          </p>
        </div>
      </EvidenceContext.Provider>
    </DockedAside>
  );
}
