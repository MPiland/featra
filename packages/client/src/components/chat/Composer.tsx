import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FULL_ACCESS_WARNING } from "@featra/work-format/modes";
import { elementKind, elementText, type SentAnnotation } from "@featra/work-format/annotations";
import { sentAnnotations, withComment, withoutAnnotation, type ComposerDraft } from "../../annotation-draft.ts";
import { SEND_COPY } from "../../annotation-send.ts";
import { CHAT_COPY } from "../../chats.ts";
import { AnnotationChip, type ChipRow } from "./AnnotationChip.tsx";
import { EMPTY_DRAFT, useComposerDraft } from "./composer-drafts.ts";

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
  /** The controls and the context meter, over the box (STORY-22). */
  above?: ReactNode;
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

/** Enter sends, Shift+Enter adds a line; while a turn runs, Stop interrupts it. */
export function Composer({ chatId, running, fullAccess, onSend, onStop, above, draftOnly }: ComposerProps) {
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

  async function send() {
    if (running || empty) return;
    const sent = draft;
    setDraft(EMPTY_DRAFT);
    setSending(true);
    const why = await onSend(sent.text, sentAnnotations(sent));
    setSending(false);
    setError(why);
    if (why) setDraft(sent);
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
      {above && <div className="composer-above">{above}</div>}
      <AnnotationChip
        rows={chipRows(draft)}
        edits={{
          onComment: (n, comment) => setDraft((now) => withComment(now, n, comment)),
          onDelete: (n) => setDraft((now) => withoutAnnotation(now, n)),
          onClear: () => setDraft((now) => ({ ...now, annotations: [] })),
        }}
      />
      <textarea
        ref={field}
        aria-label={CHAT_COPY.composer}
        placeholder={CHAT_COPY.placeholder}
        rows={draftOnly ? 8 : 3}
        value={text}
        onChange={(e) => setDraft((now) => ({ ...now, text: e.target.value }))}
        onKeyDown={onKeyDown}
      />
      {fullAccess && (
        <p className="chat-warning" role="status">
          <span aria-hidden="true">⚠</span> {FULL_ACCESS_WARNING}
        </p>
      )}
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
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
      {running && !draftOnly ? (
        <button type="button" className="btn" onClick={onStop}>
          {CHAT_COPY.stop}
        </button>
      ) : (
        <button type="submit" className="btn primary" disabled={empty || running}>
          {CHAT_COPY.send}
        </button>
      )}
    </form>
  );
}
