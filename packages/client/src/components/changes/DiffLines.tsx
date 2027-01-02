import { memo, type ReactNode } from "react";
import { lineSide, shownLine } from "@featra/work-format/diff-text";
import { FOLDER_CHANGES_COPY, type LineKind, type PatchHunk, type PatchLine } from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";
import { LINE_COMMENT_COPY } from "@featra/work-format/line-comments";
import type { LineRange, NumberActions } from "./useLinePicker.ts";
import { LINE_CLASS } from "./useKeptPlace.ts";

const SIGN: Record<LineKind, string> = { same: " ", added: "+", removed: "−" };

interface LineProps {
  line: PatchLine;
  mixed: boolean;
  /** Its place among all the lines shown. */
  index: number;
  /** The one number in the Tab order. */
  active: boolean;
  /** Among the lines being chosen or commented on. */
  picked: boolean;
  /** What its number does; null where the chat takes no comments. */
  actions: NumberActions | null;
}

/** One line. `data-side` and `data-line`, with the file's path, are what it is known by. */
const Line = memo(function Line({ line, mixed, index, active, picked, actions }: LineProps) {
  const at = lineSide(line);
  return (
    <div
      className={LINE_CLASS}
      data-kind={line.kind}
      data-side={at.side}
      data-line={at.line}
      data-picked={picked}
      onPointerEnter={actions ? () => actions.over(index) : undefined}
    >
      {actions ? (
        <button
          type="button"
          className="diff-number"
          data-control="line"
          data-index={index}
          aria-label={LINE_COMMENT_COPY.line(line)}
          aria-pressed={picked}
          tabIndex={active ? 0 : -1}
          onPointerDown={(e) => actions.down(e, index)}
          onClick={(e) => e.detail === 0 && actions.press(index)}
          onKeyDown={(e) => actions.key(e, index)}
          onFocus={() => actions.focus(index)}
          onBlur={actions.blur}
        >
          {at.line}
        </button>
      ) : (
        <span className="diff-number" aria-hidden="true">
          {at.line}
        </span>
      )}
      <span className="diff-sign" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      {line.kind !== "same" && <span className="sr-only">{`${FOLDER_CHANGES_COPY.side[line.kind]}: `}</span>}
      <span className="diff-code">{shownLine(line.text, mixed)}</span>
      {line.noEnd && <span className="diff-no-end">{FOLDER_CHANGES_COPY.noEnd}</span>}
    </div>
  );
});

/** Where a hunk starts, and the part of the file git says it is in. */
const headingOf = (hunk: PatchHunk) => {
  const first = hunk.lines[0];
  const line = first ? FOLDER_CHANGES_COPY.line(lineSide(first).line) : "";
  return hunk.heading ? `${line} · ${shownCode(hunk.heading)}` : line;
};

interface DiffLinesProps {
  rounds: readonly PatchHunk[][];
  mixed: boolean;
  active: number;
  picked: LineRange | null;
  actions: NumberActions | null;
  /** What shows under a line: its comments, and the editor. */
  under: ReadonlyMap<number, ReactNode>;
}

/** The file's changed lines, in their parts. */
export const DiffLines = memo(function DiffLines({ rounds, mixed, active, picked, actions, under }: DiffLinesProps) {
  let next = 0;
  return rounds.map((hunks, round) => (
    // oxlint-disable-next-line react/no-array-index-key -- the rounds are in order, and only added to
    <div key={round}>
      {rounds.length > 1 && <p className="diff-round">{FOLDER_CHANGES_COPY.round(round + 1, rounds.length)}</p>}
      {hunks.map((hunk, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a hunk has nothing else to be known by
        <div key={i}>
          <p className="diff-hunk">{headingOf(hunk)}</p>
          {hunk.lines.flatMap((line) => {
            const index = next++;
            const key = `${line.old ?? ""}:${line.new ?? ""}`;
            return [
              <Line
                key={key}
                line={line}
                mixed={mixed}
                index={index}
                active={index === active}
                picked={picked !== null && index >= picked.from && index <= picked.to}
                actions={actions}
              />,
              under.get(index),
            ];
          })}
        </div>
      ))}
    </div>
  ));
});
