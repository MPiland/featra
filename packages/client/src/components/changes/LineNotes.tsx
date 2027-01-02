import { useEffect, useRef, type KeyboardEvent } from "react";
import { commentCode, COMMENT_LIMITS, LINE_COMMENT_COPY, linesText } from "@featra/work-format/line-comments";
import { commentRow, editComment, removeComment, type DraftComment } from "../../line-comment-draft.ts";
import { ChipItem, COMMENT_WORDS } from "../chat/AnnotationChip.tsx";
import { Button } from "../controls/Button.tsx";
import { useLineNotes } from "./useLineNotes.ts";

/** A draft comment with its place among the draft's. */
export interface NumberedComment {
  comment: DraftComment;
  index: number;
}

/**
 * Comments in the chat's draft (STORY-101), at their lines or, `away` from them, with the code they were made on. They
 * change here as in the message box. Deleting one calls `onDeleted`, which finds focus a new place.
 */
export function LineComments(props: {
  chat: string;
  comments: readonly NumberedComment[];
  away?: boolean;
  onDeleted: () => void;
}) {
  const { chat, comments, away, onDeleted } = props;
  const { change } = useLineNotes(chat);
  return (
    <ol className="diff-note">
      {comments.map(({ comment, index }) => {
        const { code, said, ...row } = commentRow(comment, index);
        return (
          <ChipItem
            key={comment.key}
            row={{ ...row, kind: linesText(comment.lines), ...(away ? { code, said } : {}) }}
            words={COMMENT_WORDS}
            max={COMMENT_LIMITS.comment}
            edits={{
              onComment: (_n, text) => change.draft((now) => editComment(now, comment.key, text)),
              onDelete: () => {
                change.draft((now) => removeComment(now, comment.key));
                onDeleted();
              },
            }}
          />
        );
      })}
    </ol>
  );
}

/** What the editor can do with what is written. */
export interface NoteActions {
  onAdd: () => void;
  /** Cancel or Escape: asks first when there is text. */
  onCancel: () => void;
}

/**
 * Writing a comment (STORY-101), under its lines. Its text is kept in the window as it is written, so closing the pane
 * or going to another file or chat loses nothing. Ctrl+Enter (⌘↩ on macOS) adds it, and Escape cancels. `takeFocus`
 * says once that it is to have focus.
 */
export function NoteEditor(props: {
  chat: string;
  takeFocus: () => boolean;
  actions: NoteActions;
  /** The chat takes no comments any more: the text stays, to copy or let go. */
  refused: boolean;
  /** Its lines aren't in the changes as they were: it shows them, with what became of them. */
  said?: string;
}) {
  const { chat, takeFocus, actions, refused, said } = props;
  const { note, change } = useLineNotes(chat);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!field.current || !takeFocus()) return;
    field.current.focus();
    field.current.scrollIntoView?.({ block: "nearest" });
  });
  if (!note) return null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      // The pane stays open: this Escape is the comment's.
      e.preventDefault();
      actions.onCancel();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      actions.onAdd();
    }
  };
  const name = LINE_COMMENT_COPY.on(linesText(note.lines));
  return (
    // Keys pressed on its buttons are the comment's too.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="diff-note diff-editor" data-actions="comment" onKeyDown={onKeyDown}>
      <span className="diff-editor-name">{name}</span>
      {said && <span className="annotation-chip-said">{said}</span>}
      {said && <pre className="annotation-chip-code">{commentCode(note.lines).join("\n")}</pre>}
      <textarea
        ref={field}
        className="text-field"
        aria-label={name}
        rows={3}
        maxLength={COMMENT_LIMITS.comment}
        value={note.comment}
        onChange={(e) => change.note({ ...note, comment: e.target.value })}
      />
      <div className="diff-editor-actions">
        <Button variant="primary" disabled={refused || !note.comment.trim()} onClick={actions.onAdd}>
          {LINE_COMMENT_COPY.add}
        </Button>
        <Button onClick={actions.onCancel}>{LINE_COMMENT_COPY.cancel}</Button>
      </div>
    </div>
  );
}

/** Asks before an unfinished comment goes (STORY-101); the safe answer has focus, and is Escape's too. */
export function DiscardNote(props: { where: string; onDiscard: () => void; onKeep: () => void }) {
  const { where, onDiscard, onKeep } = props;
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="diff-ask"
      data-actions="comment"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onKeep();
      }}
    >
      <span role="alert">{LINE_COMMENT_COPY.ask(where)}</span>
      <Button ref={keep} onClick={onKeep}>
        {LINE_COMMENT_COPY.keep}
      </Button>
      <Button variant="danger" onClick={onDiscard}>
        {LINE_COMMENT_COPY.discard}
      </Button>
    </div>
  );
}
