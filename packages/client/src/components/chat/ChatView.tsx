import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EMPTY_CHAT } from "@featra/work-format/chat";
import { ASK_MODE, modeLabel, modeWhere } from "@featra/work-format/modes";
import { CHAT_COPY, type ChatBridge, type ChatRoleRef, type ChatUpdate } from "../../chats.ts";
import { BrowserToolsSwitch } from "./BrowserToolsSwitch.tsx";
import { Composer } from "./Composer.tsx";
import type { ComposerAttach } from "./ComposerFiles.tsx";
import { ComposerControls } from "./ComposerControls.tsx";
import { labelOf } from "./composer-menus.ts";
import { ContextMeter } from "./ContextMeter.tsx";
import { useChatControls } from "./use-chat-controls.ts";
import { Transcript } from "./Transcript.tsx";
import { sentImages } from "./sent-images.ts";
import type { AcceptActions } from "../../card-pane.ts";
import { AcceptStory } from "../work/AcceptStory.tsx";
import { MergeStory, type MergeAction } from "../work/MergeStory.tsx";
import { NotMerged } from "../work/NotMerged.tsx";
import { StoryStop, type StopActions, type StopState } from "../work/StoryStop.tsx";
import { Button } from "../controls/Button.tsx";

/** The chat the user opened: its id and the role it started from. */
export interface OpenChat {
  id: string;
  role: ChatRoleRef;
  /** The story this chat is the session of: its transcript is shown read-only (STORY-53). */
  story?: string;
  /** A subagent the session spawned: its transcript is read-only, and Stop ends it alone where the provider can (STORY-55). */
  subagent?: { stoppable: boolean };
}

export interface ChatViewProps {
  chats: ChatBridge;
  chat: OpenChat;
  /** The project folder, where a new chat with the same role starts. */
  dir: string;
  /** A new chat started from this one's role. */
  onStarted: (id: string, role: ChatRoleRef) => void;
  /** Hears whether the chat's history is gone, so that it takes no more messages (STORY-101). */
  onGone?: (gone: boolean) => void;
  /** What the header offers beside the chat's settings (STORY-49: Review draft). */
  headerExtra?: ReactNode;
  /** A story session's Stop and Resume, and whether its story is Stopped (STORY-53). */
  story?: Omit<StopState, "active"> & {
    queued: boolean;
    actions: StopActions;
    /** The story waits in Acceptance: Accept and Send back are offered at the end of the chat (STORY-23). */
    awaiting: boolean;
    acceptance: AcceptActions;
    /** Knowledge changes wait for review (STORY-98): Accept opens the story's card, where they are reviewed. */
    review?: (() => void) | undefined;
    /** The story is Verified and can merge: Merge is offered beside Accept (STORY-12). */
    mergeable: boolean;
    /** It is merged: an old refusal to merge goes (BUG-90). */
    merged: boolean;
    merge: MergeAction;
    /** Why the story didn't merge on its own, while that stands (STORY-60); null otherwise. */
    notMerged: string | null;
  };
}

/** Until the server's first update, the transcript is empty and busy. */
const LOADING: ChatUpdate = { chat: EMPTY_CHAT, error: null };

/** One chat: the role it runs as, its transcript, and the composer. A chat whose history is gone offers a new one. */
export function ChatView({ chats, chat, dir, onStarted, onGone, headerExtra, story }: ChatViewProps) {
  const [update, setUpdate] = useState(LOADING);
  const [actionError, setActionError] = useState<string | null>(null);
  useEffect(() => chats.watch(chat.id, setUpdate), [chats, chat.id]);
  const controls = useChatControls(chats, chat.id, dir, chat.role.id, chat.subagent === undefined);
  const { items, running, model, usage } = update.chat;
  const settings = controls.state?.settings;
  // Once a setting has been changed here, the header shows what the chat now runs with.
  const mine = (key: keyof NonNullable<typeof settings>) => (controls.changed.has(key) ? settings?.[key] : undefined);
  // The header names them as the composer's menus do: by their labels (STORY-82).
  const choices = controls.state?.controls;
  const modeChoice = choices?.modes.find((m) => m.value === mine("mode"));
  const mode = update.mode ?? ASK_MODE;
  const fullAccess = modeChoice ? modeChoice.fullAccess === true : mode.fullAccess;
  const roleName = controls.roles.find((r) => r.id === mine("role"))?.name ?? chat.role.name;
  const error = update.error ?? actionError;
  const readOnly = chat.story !== undefined || chat.subagent !== undefined;
  const gone = items.some((item) => item.kind === "notice" && item.notice.type === "gone");
  useEffect(() => onGone?.(gone), [onGone, gone]);
  // + shows where the host saves files and the chat's agent takes them (STORY-84), checked by its provider's rules.
  const rules = controls.state?.attachments;
  const attach = useMemo<ComposerAttach | undefined>(
    () => (chats.attach && rules ? { bridge: chats.attach, rules, load: sentImages(chats) } : undefined),
    [chats, rules],
  );
  const newChat = async () => {
    const started = await chats.start(dir, chat.role.id);
    if (started.ok) onStarted(started.id, chat.role);
    else setActionError(started.error);
  };
  return (
    <section className="chat" aria-label={roleName} data-chat={chat.id}>
      <header className="chat-head" data-actions="chat">
        <span className="chat-role">{roleName}</span>
        {!chat.subagent && (
          <span className="chat-meta">
            <span className="chat-settings">
              {labelOf(choices?.models, mine("model") ?? model ?? chat.role.model)} ·{" "}
              {labelOf(choices?.efforts, mine("effort") ?? chat.role.effort)} ·
            </span>{" "}
            <span className="chat-mode" title={modeChoice ? undefined : (modeWhere(mode) ?? undefined)}>
              {modeChoice ? modeChoice.label : modeLabel(mode)}
            </span>
          </span>
        )}
        {headerExtra}
        {!chat.subagent && <BrowserToolsSwitch chats={chats} id={chat.id} onError={setActionError} />}
        {chat.subagent?.stoppable && (
          <Button
            size="sm"
            label={CHAT_COPY.stopSubagent(roleName)}
            onClick={() => {
              setActionError(null);
              void chats.stop(chat.id).then(setActionError);
            }}
          >
            {CHAT_COPY.stop}
          </Button>
        )}
        {chat.story && story && (
          <StoryStop
            id={chat.story}
            state={{ stopped: story.stopped, resumable: story.resumable, active: running || story.queued }}
            actions={story.actions}
          />
        )}
      </header>
      {update.note && <p className="chat-note">{update.note}</p>}
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
      {/* Only the transcript is busy: a screen reader may hold back an error shown inside a busy section (BUG-89). */}
      <Transcript
        busy={update === LOADING}
        items={items}
        running={running}
        actions={{
          onNewChat: () => void newChat(),
          onAnswer: (tool, answer) => chats.approve(chat.id, tool, answer),
          onAnswerQuestion: (tool, answers) => chats.answer(chat.id, tool, answers),
          onUndoLog: (entry) => chats.undoLog(chat.id, entry),
          loadImage: sentImages(chats),
        }}
      />
      {chat.story && story && (
        <div className="chat-accept" data-actions="story">
          {story.awaiting && (
            <AcceptStory id={chat.story} actions={story.acceptance} sendBack={!story.merged} review={story.review} />
          )}
          {story.notMerged && <NotMerged reason={story.notMerged} />}
          <MergeStory
            id={chat.story}
            mergeable={story.mergeable}
            merged={story.merged}
            merge={story.merge}
            besideAccept={story.awaiting}
          />
        </div>
      )}
      {readOnly && (
        <p className="chat-note" role="note">
          {chat.subagent ? CHAT_COPY.watchingSubagent : CHAT_COPY.watching}
        </p>
      )}
      {!gone && !chat.subagent && (
        <Composer
          chatId={chat.id}
          running={running}
          fullAccess={fullAccess}
          // A story session's agent is watched; its composer shows only with a draft Send put there (STORY-76).
          draftOnly={readOnly}
          below={
            readOnly ? undefined : (
              <>
                <ComposerControls model={controls} onError={setActionError} />
                <ContextMeter usage={usage} />
              </>
            )
          }
          attach={attach}
          onSend={(...message) => chats.send(chat.id, ...message)}
          onStop={() => {
            setActionError(null);
            void chats.stop(chat.id).then(setActionError);
          }}
        />
      )}
    </section>
  );
}
