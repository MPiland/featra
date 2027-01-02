import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FULL_ACCESS_WARNING } from "@featra/work-format/modes";
import { ANNOTATION_LIMITS, elementKind, elementText, type SentAnnotation } from "@featra/work-format/annotations";
import { COMMENT_LIMITS, commentsRefusal, type LineComment } from "@featra/work-format/line-comments";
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
import { commentRow, editComment, removeComment, removeComments, sentComments } from "../../line-comment-draft.ts";
import { SendIcon, StopIcon } from "../icons.tsx";
import { AnnotationChip, COMMENT_WORDS, type ChipRow } from "./AnnotationChip.tsx";
import { EMPTY_DRAFT, holdsAnything, joinDrafts, useComposerDraft } from "./composer-drafts.ts";
import { sentFiles } from "./composer-attach.ts";
import { AttachButton, AttachmentChips, useComposerFiles, type ComposerAttach } from "./ComposerFiles.tsx";
import { DictateButton, DictationHint, useDictation } from "./ComposerDictation.tsx";
import { Button } from "../controls/Button.tsx";

interface ComposerProps {
  /**
   * The chat it writes to: its unsent draft is kept in the window's drafts until sent or discarded, and the annotations
   * Send puts for it (STORY-76) land beside the box, as one chip.
   */
  chatId?: string;
  running: boolean;
  /** A mode that lets the agent do anything without asking: marked beside the box, not only named in the header. */
  fullAccess?: boolean;
  /**
   * Sends the message, and the annotations, files and comments going with it; resolves with why it wasn't sent, or
   * null.
   */
  onSend: (
    text: string,
    annotations: SentAnnotation[],
    files: string[],
    comments: LineComment[],
  ) => Promise<string | null>;
  /** Attaching files (STORY-84): absent where the host can't save them or the chat's agent takes none. */
  attach?: ComposerAttach;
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
 * Send's place. Enter sends, Shift+Enter adds a line. The box's foot keeps a slot at each end: + at the left attaches
 * files (STORY-84), shown as chips above the text, and the mic before Send starts the OS's dictation (STORY-85). The
 * session controls sit in a small row under the box.
 */
export function Composer({ chatId, running, fullAccess, onSend, onStop, below, draftOnly, attach }: ComposerProps) {
  const { draft, setDraft, landed, seen } = useComposerDraft(chatId);
  const files = useComposerFiles(attach, draft, setDraft);
  const [error, setError] = useState<string | null>(null);
  // A sent draft waits for the server's answer: a draft-only composer stays, to take it back if refused.
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation(field);
  // A draft that landed brings the box into view and focus.
  useEffect(() => {
    if (!landed) return;
    field.current?.focus();
    field.current?.scrollIntoView?.({ block: "nearest" });
    seen();
  }, [landed, seen]);
  const { text, annotations } = draft;
  const attached = draft.files ?? [];
  const comments = draft.comments ?? [];
  // Annotations, files and comments go on their own: the box may be left empty.
  const empty = !holdsAnything({ ...draft, text: text.trim() });
  // The server takes no more in one message: Send waits until some are deleted.
  const over =
    annotations.length > ANNOTATION_LIMITS.annotations
      ? SEND_COPY.tooMany(ANNOTATION_LIMITS.annotations)
      : commentsRefusal(comments);

  async function send() {
    if (running || empty || over !== null) return;
    const sent = draft;
    // While it is on its way, a Send that lands numbers on past it, so a refused message can come back beside it.
    setDraft(annotations.length ? { ...EMPTY_DRAFT, highest: nextNumber(sent) - 1 } : EMPTY_DRAFT);
    setSending(true);
    files.clearRefused();
    dictation.clear();
    // Sent from the button or the keyboard, the user stays in the text to write the next message.
    field.current?.focus();
    const why = await onSend(sent.text, sentAnnotations(sent), sentFiles(sent), sentComments(sent));
    setSending(false);
    setError(why);
    if (why) setDraft((now) => joinDrafts(sent, now));
    else setDraft((now) => (holdsAnything(now) ? now : EMPTY_DRAFT));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void send();
  }

  if (draftOnly && empty && !error && !sending) return null;
  return (
    // Files dropped anywhere on the composer attach (STORY-84); + and paste are the keyboard's ways to attach.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      className={draftOnly ? "chat-composer draft-only" : "chat-composer"}
      data-actions="composer"
      aria-label={draftOnly ? SEND_COPY.draft : undefined}
      onDragOver={files.onDragOver}
      onDrop={files.onDrop}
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
      <AnnotationChip
        rows={comments.map((c, i) => commentRow(c, i, c.key))}
        words={COMMENT_WORDS}
        max={COMMENT_LIMITS.comment}
        edits={{
          onComment: (n, comment) => setDraft((now) => editComment(now, comments[n - 1]?.key ?? "", comment)),
          onDelete: (n) => setDraft((now) => removeComment(now, comments[n - 1]?.key ?? "")),
          onClear: () => setDraft(removeComments),
        }}
      />
      {fullAccess && (
        <p className="chat-warning" role="status">
          <span aria-hidden="true">⚠</span> {FULL_ACCESS_WARNING}
        </p>
      )}
      {over !== null && (
        <p className="chat-warning" role="status">
          {over}
        </p>
      )}
      {files.refused.map((r) => (
        <p key={r.key} className="chat-warning" role="alert">
          {r.why}
        </p>
      ))}
      {/* The box draws the frame, and the text's focus ring round it (the text names it in data-focus-frame); a button in
          the box shows its own ring. */}
      <div className="composer-box">
        {/* The draft's files show even where no more can be attached, so what Send sends is never hidden. */}
        <AttachmentChips files={attached} load={attach?.load} onRemove={files.remove} />
        <textarea
          ref={field}
          data-focus-frame=".composer-box"
          aria-label={CHAT_COPY.composer}
          placeholder={CHAT_COPY.placeholder}
          rows={draftOnly ? 8 : 3}
          value={text}
          onChange={(e) => {
            dictation.clear();
            setDraft((now) => ({ ...now, text: e.target.value }));
          }}
          onKeyDown={onKeyDown}
          onPaste={files.onPaste}
        />
        <div className="composer-foot">
          <div className="composer-slot" data-slot="start">
            {attach && <AttachButton onClick={files.pick} />}
          </div>
          <div className="composer-slot" data-slot="end">
            {/* The mic (STORY-85), before Send, where the OS has dictation; the line beside it says how to start it. */}
            {dictation.available && <DictationHint hint={dictation.hint} />}
            {dictation.available && <DictateButton onClick={dictation.dictate} />}
            {/* Keyed: Stop is its own button, so it never takes over Send's focus or a press that began on Send. */}
            {running && !draftOnly ? (
              <Button
                key="stop"
                size="sm"
                className="composer-send stop tip-above tip-end"
                icon={<StopIcon />}
                label={CHAT_COPY.stop}
                onClick={onStop}
              />
            ) : (
              <Button
                key="send"
                type="submit"
                variant="primary"
                size="sm"
                className="composer-send tip-above tip-end"
                icon={<SendIcon />}
                label={CHAT_COPY.send}
                disabled={empty || running || over !== null}
              />
            )}
          </div>
        </div>
      </div>
      {(below || draftOnly) && (
        <div className="composer-row">
          {below}
          {draftOnly && (
            <Button
              variant="danger"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
                setError(null);
              }}
            >
              {SEND_COPY.discard}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
