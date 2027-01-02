import { useEffect, useId, useRef, useState } from "react";
import { CHAT_PANE_IDS, type ChatPaneControls, type ChatPaneId } from "../../chat-panes.ts";
import type { ChatSummary } from "@featra/work-format/chat-list";
import { featuresLedBy } from "@featra/work-format/feature-progress";
import { PROGRESS_COPY, WORK_COPY, type WorkBridge } from "../../work-list.ts";
import { OpenBrowserContext } from "../browser/browser-context.tsx";
import { CardBrowserButton } from "../browser/BrowserButton.tsx";
import { useBrowserDock } from "../browser/useBrowserDock.tsx";
import type { ChosenWidth } from "../work/PaneHandle.tsx";
import { SidePane, type Docked } from "../work/SidePane.tsx";
import { useDockedPane } from "../work/useDockedPane.ts";
import { useWorkList } from "../work/useWorkList.ts";
import { ChatPaneToggle, ChatToolPane } from "./ChatToolPane.tsx";
import { ChatView, type ChatViewProps } from "./ChatView.tsx";
import { messageRefused, useStoryTurn } from "./useStoryTurn.ts";
import { chatDraft } from "./chat-draft.ts";
import { HeadButton } from "./HeadButton.tsx";
import { useCommentPlaces } from "../changes/useLineNotes.ts";
import { ProgressIcon, ReviewIcon } from "../icons.tsx";

export interface ChatDraftProps extends ChatViewProps {
  work: WorkBridge;
  paneWidth: ChosenWidth;
  /** Opened from Review draft in Work: show the draft, and focus it, as soon as it is known. Called once it has. */
  review: (() => void) | null;
  /** The project's chats as the sidebar lists them: which features this chat leads, and its stories' sessions. */
  chatList: readonly ChatSummary[];
  /** Opens a chat: a story's session, from the feature progress pane (STORY-24). */
  onOpenChat: (chat: string) => void;
  platform: string;
  /** Hears which of the chat's own panes shows and how to toggle them, for View and the shortcuts; null on leaving. */
  onPanes: (panes: ChatPaneControls | null) => void;
}

/** What the right slot shows: a card or a feature's progress, or one of the chat's own panes (FEAT-14). */
type Shown = Docked | { kind: "tool"; pane: ChatPaneId; focus: boolean };

/**
 * A chat with its draft (STORY-49): the feature the chat drafted opens as a card pane docked beside it, full height,
 * and the user's edits there save to the owner copy like any card pane's. It opens by itself when the chat makes the
 * draft while it is open, leaving focus in the composer; Review draft in the header (or in Work) opens it otherwise.
 * A chat that leads a feature has Feature progress in its header, which opens that feature's progress in the same
 * place (STORY-24). A story's chat, and a chat that leads a feature, have Browser while that card can be served,
 * which docks the running app beside the chat (STORY-74). Every chat has Changes in its header, which takes the same
 * place too (STORY-26).
 */
export function ChatDraft(props: ChatDraftProps) {
  const { work, paneWidth, review, chatList, onOpenChat, platform, onPanes, ...view } = props;
  const list = useWorkList(work, view.dir)?.list;
  const draft = chatDraft(list, view.chat.id);
  const led = list ? featuresLedBy(view.chat.id, list, chatList)[0]?.id : undefined;
  const [shown, setShown] = useState<Shown | null>(null);
  // What the draft was at the last render: it opening while the chat is open opens the pane (without focus).
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  // After the pane closes, focus goes to the button that brings it back.
  const refocus = useRef<"review" | "progress" | ChatPaneId | null>(null);
  const paneId = useId();
  const reopen = useRef<HTMLButtonElement>(null);
  const progressButton = useRef<HTMLButtonElement>(null);
  const browser = useBrowserDock(view.dir, shown !== null, { list, chats: chatList, openChat: onOpenChat });
  const { splitRef, split, cardSplit, width, onMove, choose } = useDockedPane(paneWidth, browser.reserve);
  const browsable = view.chat.story ?? led;
  const storyTurn = useStoryTurn(work, view);
  const [gone, setGone] = useState(false);
  useCommentPlaces(view.chats.changes, view.chat.id);
  if (draft !== seen) {
    setSeen(draft);
    if (draft && review) setShown({ kind: "card", id: draft, focus: true });
    // It doesn't take the place of a pane the user opened; Review draft in the header has it.
    else if (draft && seen === null && shown?.kind !== "tool") setShown({ kind: "card", id: draft, focus: false });
  }
  // Once the draft is shown (or there is none), the request is used up; coming back to the chat won't open it again.
  useEffect(() => {
    if (review && (shown || draft === null)) review();
  }, [review, shown, draft]);
  useEffect(() => {
    if (!refocus.current) return;
    const to = refocus.current;
    refocus.current = null;
    if (to === "progress") progressButton.current?.focus();
    else if (to === "review") reopen.current?.focus();
    else splitRef.current?.querySelector<HTMLElement>(`.chat-head [data-pane="${to}"]`)?.focus();
  });

  const openCard = (id: string | undefined) => id && setShown({ kind: "card", id, focus: true });
  const close = () => {
    const fromProgress = shown?.kind === "progress" || (shown?.kind === "card" && shown.progress !== undefined);
    refocus.current = shown?.kind === "tool" ? shown.pane : fromProgress ? "progress" : "review";
    setShown(null);
  };
  const tool = shown?.kind === "tool" ? shown.pane : null;
  const toggle = (pane: ChatPaneId) => (tool === pane ? close() : setShown({ kind: "tool", pane, focus: true }));
  // The app calls the toggle of the last render, and hears only of a pane opening or closing.
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => onPanes({ shown: tool, toggle: (pane) => latest.current(pane) }), [onPanes, tool]);
  useEffect(() => () => onPanes(null), [onPanes]);
  const progressShown = shown?.kind === "progress";
  const reviewButton =
    draft && shown?.kind !== "card" ? (
      <HeadButton
        ref={reopen}
        icon={<ReviewIcon />}
        words={WORK_COPY.reviewDraft}
        onClick={() => setShown({ kind: "card", id: draft, focus: true })}
      />
    ) : null;
  const progress = led ? (
    <HeadButton
      ref={progressButton}
      icon={<ProgressIcon />}
      words={PROGRESS_COPY.open}
      aria-expanded={progressShown}
      aria-controls={progressShown ? paneId : undefined}
      onClick={() => (progressShown ? close() : setShown({ kind: "progress", feature: led, focus: true }))}
    />
  ) : null;
  const layout = { split: cardSplit, width, onMove, choose };
  return (
    <OpenBrowserContext.Provider value={browser.opener}>
      <div ref={splitRef} className="work-split">
        <ChatView
          {...view}
          onGone={setGone}
          headerExtra={
            <>
              {reviewButton}
              {progress}
              {browsable && <CardBrowserButton work={work} dir={view.dir} id={browsable} />}
              {CHAT_PANE_IDS.map((pane) => (
                <ChatPaneToggle
                  key={pane}
                  pane={pane}
                  shown={tool === pane}
                  paneId={paneId}
                  platform={platform}
                  onToggle={() => toggle(pane)}
                />
              ))}
            </>
          }
          story={
            storyTurn && {
              ...storyTurn,
              review: storyTurn.reviewFirst ? () => openCard(view.chat.story) : undefined,
              actions: {
                stop: (id) => work.stopStory(view.dir, id),
                resume: (id) => work.resumeStory(view.dir, id),
              },
              acceptance: {
                accept: (id) => work.acceptStory(view.dir, id),
                sendBack: (id, reason, addCriterion) => work.sendBackStory(view.dir, id, reason, addCriterion),
              },
              merge: (id) => work.mergeStory(view.dir, id),
            }
          }
        />
        {shown?.kind === "tool" && (
          <ChatToolPane
            pane={shown.pane}
            focus={shown.focus}
            chats={view.chats}
            chat={view.chat.id}
            refusal={messageRefused(view.chat, gone, storyTurn)}
            layout={layout}
            paneId={paneId}
            onClose={close}
          />
        )}
        {shown && shown.kind !== "tool" && (
          <SidePane
            docked={shown}
            onDock={setShown}
            onClose={close}
            work={work}
            dir={view.dir}
            layout={layout}
            paneId={paneId}
            list={list}
            chats={chatList}
            onOpenChat={onOpenChat}
          />
        )}
        {browser.pane(split)}
      </div>
    </OpenBrowserContext.Provider>
  );
}
