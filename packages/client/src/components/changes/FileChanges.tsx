import { memo, useMemo } from "react";
import { changedEndings, lineSide, shownLine } from "@featra/work-format/diff-text";
import {
  FOLDER_CHANGES_COPY,
  type ChangedFile,
  type FilePatch,
  type LineKind,
  type PatchHunk,
  type PatchLine,
} from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";
import type { ChangesBridge } from "../../changes-bridge.ts";
import { Button } from "../controls/Button.tsx";
import { useFilePatch, versionOf } from "./useChanges.ts";
import { LINE_CLASS, useKeptPlace } from "./useKeptPlace.ts";

const SIGN: Record<LineKind, string> = { same: " ", added: "+", removed: "−" };

/** One line. `data-side` and `data-line`, with the file's path, are what it is known by (STORY-101). */
function Line({ line, mixed }: { line: PatchLine; mixed: boolean }) {
  const at = lineSide(line);
  return (
    <div className={LINE_CLASS} data-kind={line.kind} data-side={at.side} data-line={at.line}>
      <span className="diff-number" aria-hidden="true">
        {at.line}
      </span>
      <span className="diff-sign" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      {line.kind !== "same" && <span className="sr-only">{`${FOLDER_CHANGES_COPY.side[line.kind]}: `}</span>}
      <span className="diff-code">{shownLine(line.text, mixed)}</span>
      {line.noEnd && <span className="diff-no-end">{FOLDER_CHANGES_COPY.noEnd}</span>}
    </div>
  );
}

/** Where a hunk starts, and the part of the file git says it is in. */
const headingOf = (hunk: PatchHunk) => {
  const first = hunk.lines[0];
  const line = first ? FOLDER_CHANGES_COPY.line(lineSide(first).line) : "";
  return hunk.heading ? `${line} · ${shownCode(hunk.heading)}` : line;
};

const Lines = memo(function Lines({ rounds, mixed }: { rounds: readonly PatchHunk[][]; mixed: boolean }) {
  return rounds.map((hunks, round) => (
    // oxlint-disable-next-line react/no-array-index-key -- the rounds are in order, and only added to
    <div key={round}>
      {rounds.length > 1 && <p className="diff-round">{FOLDER_CHANGES_COPY.round(round + 1, rounds.length)}</p>}
      {hunks.map((hunk, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a hunk has nothing else to be known by
        <div key={i}>
          <p className="diff-hunk">{headingOf(hunk)}</p>
          {hunk.lines.map((line) => (
            <Line key={`${line.old ?? ""}:${line.new ?? ""}`} line={line} mixed={mixed} />
          ))}
        </div>
      ))}
    </div>
  ));
});

/** The lines in a scroller of their own, which the keyboard reaches and which keeps the reader's place. */
function PatchView({ path, rounds }: { path: string; rounds: readonly PatchHunk[][] }) {
  const texts = useMemo(() => rounds.flat().flatMap((h) => h.lines.map((l) => `${l.kind} ${l.text}`)), [rounds]);
  const { mixed, only } = useMemo(() => changedEndings(rounds), [rounds]);
  const { scroller, onScroll } = useKeptPlace(texts);
  return (
    <>
      {only && (
        <p className="meta" role="status">
          {FOLDER_CHANGES_COPY.endings}
        </p>
      )}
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
        <div className="diff-lines">
          <Lines rounds={rounds} mixed={mixed} />
        </div>
      </div>
    </>
  );
}

interface FileChangesProps {
  bridge: ChangesBridge;
  /** The chat whose folder it is in. */
  id: string;
  path: string;
  /** The file as the list has it; undefined when it isn't there (any more, or past the list's limit). */
  file: ChangedFile | undefined;
  /** The list holds every changed file, so one that isn't in it has no changes. */
  complete: boolean;
  /** What the list is compared with, and differs when it is. */
  base: string;
}

/** The chosen file's changes, line by line, or why there are none to show. Mounted once per file. */
export function FileChanges({ bridge, id, path, file, complete, base }: FileChangesProps) {
  const gone = !file && complete;
  const known: FilePatch | undefined = gone ? { state: "none" } : file?.unshown ? { state: file.unshown } : undefined;
  const { patch, error, retry } = useFilePatch(bridge, id, path, file ? versionOf(base, file) : base, known);
  const copy = FOLDER_CHANGES_COPY;
  const said = gone ? copy.gone : patch && patch.state !== "lines" ? copy[patch.state] : null;
  return (
    <div className="changes-file">
      <h3 className="changes-file-name">{shownCode(path)}</h3>
      {error && (
        <div className="changes-error" role="alert">
          <span>
            {copy.unreadable} {error}
          </span>
          <Button onClick={retry}>{copy.retry}</Button>
        </div>
      )}
      {!patch && !error && (
        <p className="meta" role="status">
          {copy.loading}
        </p>
      )}
      {said && (
        <p className="meta" role="status">
          {said}
        </p>
      )}
      {patch?.state === "lines" && <PatchView path={path} rounds={patch.rounds} />}
    </div>
  );
}
