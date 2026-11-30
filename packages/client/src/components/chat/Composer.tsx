import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FULL_ACCESS_WARNING } from "@featra/work-format/modes";
import { ANNOTATION_LIMITS, elementKind, elementText, type SentAnnotation } from "@featra/work-format/annotations";
import {
  nextNumber,
  sentAnnotations,
  withComment,
  withoutAllAnnotations,
  withoutAnnotation,
  type ComposerDraft,
} from "../../annotation-draft.ts";
import { SEND_COPY } from "../../annotation-send.ts";
import { CHAT_COPY } from "../../chats.ts";
import { SendIcon, StopIcon } from "../icons.tsx";
import { AnnotationChip, type ChipRow } from "./AnnotationChip.tsx";
import { EMPTY_DRAFT, joinDrafts, useComposerDraft } from "./composer-drafts.ts";

interface ComposerProps {
  /**
   * The chat it writes to: its unsent draft is kept in the window's drafts until sent or discarded, and the annotations
   * Send puts for it (STORY-76) land beside the box, as one chip.
   */
  chatId?: string;
  running: boolean;
  /** A mode that lets the agent do anything without asking: marked beside the box, not only named in the header. */
  fullAccess?: boolean;
  /** Sends the message and the annotations going with it; resolves with why it wasn't sent, or null. */
  onSend: (text: string, annotations: SentAnnotation[]) => Promise<string | null>;
  onStop: () => void;
  /** The session controls and the context meter, in one small row under the box (STORY-22, STORY-82). */
  below?: ReactNode;
  /**
   * Shown only while it holds a draft (STORY-76): a story session's, whose agent is otherwise only watched. It has
   * Discard, and no Stop: the session's own Stop is in its header.
   */
  draftOnly?: boolean;
}

/** The draft's annotations as the chip's card lists them: the element named by its kind and text, never its markup. */
const chipRows = (draft: ComposerDraft): ChipRow[] =>
  draft.annotations.map((a) => ({
    number: a.number,
    comment: a.comment,
    kind: elementKind(a.page),
    text: elementText(a.page),
    preview: a.screenshot?.preview ?? null,
  }));

/**
 * One framed box (STORY-82): the text fills it, and Send sits inside at its bottom right; while a turn runs, Stop takes
 * Send's place. Enter sends, Shift+Enter adds a line. The box's foot keeps a slot at each end, for the + at the left and
 * the mic beside Send (FEAT-22), so adding them moves nothing. The session controls sit in a small row under the box.
 */
export function Composer({ chatId, running, fullAccess, onSend, onStop, below, draftOnly }: ComposerProps) {
  const { draft, setDraft, landed, seen } = useComposerDraft(chatId);
  const [error, setError] = useState<string | null>(null);
  // A sent draft waits for the server's answer: a draft-only composer stays, to take it back if refused.
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  // A draft that landed brings the box into view and focus.
  useEffect(() => {
    if (!landed) return;
    field.current?.focus();
    field.current?.scrollIntoView?.({ block: "nearest" });
    seen();
  }, [landed, seen]);
  const { text, annotations } = draft;
  // Annotations go on their own: the box may be left empty.
  const empty = !text.trim() && annotations.length === 0;
  // The server takes no more in one message: Send waits until some are deleted.
  const over = annotations.length > ANNOTATION_LIMITS.annotations;

  async function send() {
    if (running || empty || over) return;
    const sent = draft;
    // While it is on its way, a Send that lands numbers on past it, so a refused message can come back beside it.
    setDraft(annotations.length ? { ...EMPTY_DRAFT, highest: nextNumber(sent) - 1 } : EMPTY_DRAFT);
    setSending(true);
    // Sent from the button or the keyboard, the user stays in the text to write the next message.
    field.current?.focus();
    const why = await onSend(sent.text, sentAnnotations(sent));
    setSending(false);
    setError(why);
    if (why) setDraft((now) => joinDrafts(sent, now));
    else setDraft((now) => (now.text || now.annotations.length ? now : EMPTY_DRAFT));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void send();
  }

  if (draftOnly && empty && !error && !sending) return null;
  return (
    <form
      className={draftOnly ? "chat-composer draft-only" : "chat-composer"}
      aria-label={draftOnly ? SEND_COPY.draft : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
      <AnnotationChip
        rows={chipRows(draft)}
        edits={{
          onComment: (n, comment) => setDraft((now) => withComment(now, n, comment)),
          onDelete: (n) => setDraft((now) => withoutAnnotation(now, n)),
          onClear: () => setDraft(withoutAllAnnotations),
        }}
      />
      {fullAccess && (
        <p className="chat-warning" role="status">
          <span aria-hidden="true">⚠</span> {FULL_ACCESS_WARNING}
        </p>
      )}
      {over && (
        <p className="chat-warning" role="status">
          {SEND_COPY.tooMany(ANNOTATION_LIMITS.annotations)}
        </p>
      )}
      {/* The box draws the frame, and the text's focus ring round it (the text names it in data-focus-frame); a button in
          the box shows its own ring. */}
      <div className="composer-box">
        <textarea
          ref={field}
          data-focus-frame=".composer-box"
          aria-label={CHAT_COPY.composer}
          placeholder={CHAT_COPY.placeholder}
          rows={draftOnly ? 8 : 3}
          value={text}
          onChange={(e) => setDraft((now) => ({ ...now, text: e.target.value }))}
          onKeyDown={onKeyDown}
        />
        <div className="composer-foot">
          {/* FEAT-22's + goes here; nothing shows until then. */}
          <div className="composer-slot" data-slot="start" />
          {/* FEAT-22's mic goes here, before Send. */}
          <div className="composer-slot" data-slot="end">
            {/* Keyed: Stop is its own button, so it never takes over Send's focus or a press that began on Send. */}
            {running && !draftOnly ? (
              <button
                key="stop"
                type="button"
                className="composer-send stop tip-above tip-end"
                aria-label={CHAT_COPY.stop}
                data-tip={CHAT_COPY.stop}
                onClick={onStop}
              >
                <StopIcon />
              </button>
            ) : (
              <button
                key="send"
                type="submit"
                className="composer-send tip-above tip-end"
                aria-label={CHAT_COPY.send}
                data-tip={CHAT_COPY.send}
                disabled={empty || running || over}
              >
                <SendIcon />
              </button>
            )}
          </div>
        </div>
      </div>
      {(below || draftOnly) && (
        <div className="composer-row">
          {below}
          {draftOnly && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
                setError(null);
              }}
            >
              {SEND_COPY.discard}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
