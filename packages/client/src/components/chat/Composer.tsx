import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FULL_ACCESS_WARNING } from "@featra/work-format/modes";
import type { ComposerDraft, DraftImage } from "../../annotation-draft.ts";
import { SEND_COPY } from "../../annotation-send.ts";
import { CHAT_COPY } from "../../chats.ts";
import { joinDrafts, useDraftInbox } from "./composer-drafts.ts";

interface ComposerProps {
  /** The chat it writes to: a draft Send put for it (STORY-76) lands in the box. */
  chatId?: string;
  running: boolean;
  /** A mode that lets the agent do anything without asking: marked beside the box, not only named in the header. */
  fullAccess?: boolean;
  /** Sends the message and the paths of its images; resolves with why it wasn't sent, or null. */
  onSend: (text: string, images: string[]) => Promise<string | null>;
  onStop: () => void;
  /** The controls and the context meter, over the box (STORY-22). */
  above?: ReactNode;
  /**
   * Shown only while it holds a draft (STORY-76): a story session's, whose agent is otherwise only watched. It has
   * Discard, and no Stop: the session's own Stop is in its header.
   */
  draftOnly?: boolean;
}

/** The images going with the message: each screenshot, its name, and Remove. */
function ComposerImages({ images, onRemove }: { images: DraftImage[]; onRemove: (index: number) => void }) {
  return (
    <ul className="composer-images" aria-label={SEND_COPY.screenshots}>
      {images.map((image, i) => (
        <li key={image.path} className="composer-image">
          {image.preview && <img src={image.preview} alt={SEND_COPY.preview(image.name)} />}
          <span className="composer-image-name">{image.name}</span>
          <button
            type="button"
            className="composer-image-remove"
            aria-label={SEND_COPY.remove(image.name)}
            onClick={() => onRemove(i)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Enter sends, Shift+Enter adds a line; while a turn runs, Stop interrupts it. */
export function Composer({ chatId, running, fullAccess, onSend, onStop, above, draftOnly }: ComposerProps) {
  const [draft, setDraft] = useState<ComposerDraft>({ text: "", images: [] });
  const [error, setError] = useState<string | null>(null);
  // A sent draft waits for the server's answer: a draft-only composer stays, to take it back if refused.
  const [sending, setSending] = useState(false);
  // Counts the drafts that landed: each one brings the box into view and focus.
  const [landed, setLanded] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  useDraftInbox(chatId, (d) => {
    setDraft((now) => joinDrafts(now, d));
    setLanded((n) => n + 1);
  });
  useEffect(() => {
    if (!landed) return;
    field.current?.focus();
    field.current?.scrollIntoView?.({ block: "nearest" });
  }, [landed]);
  const { text, images } = draft;
  const blank = !text.trim();
  const empty = blank && images.length === 0;

  async function send() {
    if (running || blank) return;
    const sent = draft;
    setDraft({ text: "", images: [] });
    setSending(true);
    const why = await onSend(
      sent.text,
      sent.images.map((i) => i.path),
    );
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
      {images.length > 0 && (
        <ComposerImages
          images={images}
          onRemove={(at) => setDraft((now) => ({ ...now, images: now.images.filter((_, i) => i !== at) }))}
        />
      )}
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
            setDraft({ text: "", images: [] });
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
        <button type="submit" className="btn primary" disabled={blank || running}>
          {CHAT_COPY.send}
        </button>
      )}
    </form>
  );
}
