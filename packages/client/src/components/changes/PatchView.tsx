import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { changedEndings } from "@featra/work-format/diff-text";
import { FOLDER_CHANGES_COPY, type PatchHunk } from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";
import { findLines, takeLines } from "@featra/work-format/line-comment-place";
import { commentsRefusal, LINE_COMMENT_COPY, linesRefusal, whereText } from "@featra/work-format/line-comments";
import { addComment, samePlace, type CommentNote } from "../../line-comment-draft.ts";
import { DiffLines } from "./DiffLines.tsx";
import { DiscardNote, LineComments, NoteEditor, type NumberedComment } from "./LineNotes.tsx";
import { useKeptPlace } from "./useKeptPlace.ts";
import { useLineNotes } from "./useLineNotes.ts";
import { useLinePicker, type LineRange } from "./useLinePicker.ts";

/**
 * What commenting needs of the pane: the chat, why it takes no comments, and the way to an unfinished one elsewhere.
 */
export interface Commenting {
  chat: string;
  /** Why the chat takes no message, so no comment; null when it does. */
  refusal: string | null;
  /** The comment being written is to have focus once it shows, or no longer. */
  wantFocus: (wanted: boolean) => void;
  /** Whether it is, said once. */
  takeFocus: () => boolean;
  /** Shows the file at `path`, where the unfinished comment is. */
  onShow: (path: string) => void;
}

interface PatchViewProps {
  path: string;
  /** Empty when the file has no changes, or none that can be shown: its comments show, with their own code. */
  rounds: readonly PatchHunk[][];
  commenting: Commenting;
}

/** The first and last of each part's lines, among all the lines. */
function partsOf(hunks: readonly PatchHunk[]): LineRange[] {
  let next = 0;
  return hunks.map(({ lines }) => ({ from: next, to: (next += lines.length) - 1 }));
}

/**
 * The lines in a scroller of their own, which the keyboard reaches and which keeps the reader's place. Their numbers
 * comment on them (STORY-101): a comment shows under its lines once it is in the chat's message, and above them all,
 * with its own code, when its lines aren't there any more.
 */
export function PatchView({ path, rounds, commenting }: PatchViewProps) {
  const { chat, refusal, wantFocus, takeFocus, onShow } = commenting;
  const copy = LINE_COMMENT_COPY;
  const refused = refusal !== null;
  const hunks = useMemo(() => rounds.flat(), [rounds]);
  const parts = useMemo(() => partsOf(hunks), [hunks]);
  const texts = useMemo(() => hunks.flatMap((h) => h.lines.map((l) => `${l.kind} ${l.text}`)), [hunks]);
  const { mixed, only } = useMemo(() => changedEndings(rounds), [rounds]);
  const { scroller, onScroll } = useKeptPlace(texts);
  const { comments, note, change } = useLineNotes(chat);
  const [said, setSaid] = useState<{ text: string; refused: boolean } | null>(null);
  // What is to replace the unfinished comment once the user lets it go: another, or nothing.
  const [asking, setAsking] = useState<{ next: CommentNote | null } | null>(null);

  const here = note?.path === path ? note : null;
  const noteAt = useMemo(
    () => (here ? findLines(here.lines, here.near, hunks) : null),
    // The text it has so far moves nothing.
    // oxlint-disable-next-line react/exhaustive-deps
    [here?.lines, here?.near, hunks],
  );
  const open = useMemo(
    () => (noteAt?.end != null ? { from: noteAt.end - noteAt.placed.lines.length + 1, to: noteAt.end } : null),
    [noteAt],
  );
  // Found for sure, the unfinished comment is known by what is there now, as the next change starts from that.
  const moved = here && noteAt?.end != null && !samePlace(here, noteAt.placed);
  useEffect(() => {
    if (moved) change.note({ ...here, lines: noteAt.placed.lines, near: noteAt.placed.near });
  });
  const partOf = (line: number) => parts.find((p) => line <= p.to) ?? { from: 0, to: 0 };

  const write = (next: CommentNote | null) => {
    setAsking(null);
    setSaid(null);
    wantFocus(next !== null);
    change.note(next);
  };
  const onPick = ({ from, to }: LineRange, extended: boolean) => {
    const taken = takeLines(hunks, from, to);
    if (taken.lines.length === 0) return false;
    const why = linesRefusal(taken.lines) ?? commentsRefusal([...(comments ?? []), taken]);
    if (why !== null) {
      setSaid({ text: why, refused: true });
      return false;
    }
    const same = open !== null && open.from === from && open.to === to;
    const next = { path, ...taken, comment: extended || same ? (here?.comment ?? "") : "" };
    if (note?.comment.trim() && !extended && !same) setAsking({ next });
    else write(next);
    return true;
  };
  const picker = useLinePicker({ lines: texts, partOf, open, onPick });

  const leave = (line: number | null | undefined) =>
    line == null ? scroller.current?.focus() : picker.focusLine(line);
  const add = () => {
    if (refusal !== null || !here?.comment.trim() || !noteAt) return;
    const { placed, end } = noteAt;
    const why = commentsRefusal([...(comments ?? []), placed]);
    if (why !== null) return setSaid({ text: why, refused: true });
    change.draft((now) => addComment(now, { path, comment: here.comment.trim(), ...placed }));
    write(null);
    setSaid({ text: copy.added, refused: false });
    leave(end);
  };
  const cancel = () => {
    if (here?.comment.trim()) return setAsking({ next: null });
    write(null);
    leave(noteAt?.end);
  };
  const keep = () => {
    if (!note) return;
    write({ ...note });
    if (note.path !== path) onShow(note.path);
  };
  // The editor keeps the same actions from render to render, so writing in it draws no line again.
  const latest = useRef({ add, cancel });
  useEffect(() => {
    latest.current = { add, cancel };
  });
  const actions = useMemo(() => ({ onAdd: () => latest.current.add(), onCancel: () => latest.current.cancel() }), []);

  const { away, under } = useMemo(() => {
    const placed = new Map<number, NumberedComment[]>();
    const lost: NumberedComment[] = [];
    for (const [index, comment] of (comments ?? []).entries()) {
      if (comment.path !== path) continue;
      const { end, placed: at } = findLines(comment.lines, comment.near, hunks);
      if (end === null) lost.push({ index, comment: hunks.length ? { ...comment, ...at } : comment });
      else placed.set(end, [...(placed.get(end) ?? []), { index, comment: { ...comment, lines: at.lines } }]);
    }
    const nodes = new Map<number, ReactNode>();
    for (const line of new Set([...placed.keys(), ...(open ? [open.to] : [])])) {
      const list = placed.get(line);
      nodes.set(
        line,
        <div key={`under ${line}`}>
          {list && <LineComments chat={chat} comments={list} onDeleted={() => picker.focusLine(line)} />}
          {open?.to === line && <NoteEditor {...{ chat, takeFocus, actions, refused }} />}
        </div>,
      );
    }
    return { away: lost, under: nodes };
    // oxlint-disable-next-line react/exhaustive-deps -- focusLine only looks where the numbers are
  }, [comments, hunks, path, chat, open, actions, takeFocus, refused]);

  const noteNow = noteAt?.placed.now;
  return (
    <>
      {only && (
        <p className="meta" role="status">
          {FOLDER_CHANGES_COPY.endings}
        </p>
      )}
      {(hunks.length > 0 || (here && refused)) && (
        <p className="meta diff-hint">{refusal === null ? copy.hint : copy.cant(refusal)}</p>
      )}
      <p className={said?.refused ? "diff-said changes-error" : "diff-said"} aria-live="polite">
        {said?.text}
      </p>
      {asking && note && (
        <DiscardNote
          where={whereText(note)}
          onKeep={keep}
          onDiscard={() => {
            write(asking.next);
            if (!asking.next) leave(noteAt?.end);
          }}
        />
      )}
      {(away.length > 0 || (here && open === null)) && (
        <div className="diff-away">
          {away.length > 0 && (
            <LineComments chat={chat} comments={away} away onDeleted={() => scroller.current?.focus()} />
          )}
          {here && open === null && (
            <NoteEditor
              chat={chat}
              takeFocus={takeFocus}
              actions={actions}
              refused={refused}
              said={noteNow && hunks.length ? copy.now[noteNow] : copy.now.away}
            />
          )}
        </div>
      )}
      {hunks.length > 0 && (
        <div
          ref={scroller}
          className="diff"
          role="region"
          aria-label={FOLDER_CHANGES_COPY.patch(shownCode(path))}
          // A scroller must be reachable to be scrolled with the keyboard.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          onScroll={onScroll}
        >
          <div ref={picker.root} className="diff-lines">
            <DiffLines
              rounds={rounds}
              mixed={mixed}
              active={picker.active}
              picked={picker.range ?? open}
              actions={refusal === null ? picker.actions : null}
              under={under}
            />
          </div>
        </div>
      )}
    </>
  );
}
