import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { FOLDER_CHANGES_COPY, type ChangedFile } from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";

/** Lines added and removed, as signs to read at a glance and as words to a screen reader. */
export function LineCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="changes-counts">
      <span className="changes-added" aria-hidden="true">
        +{added.toLocaleString("en-US")}
      </span>{" "}
      <span className="changes-removed" aria-hidden="true">
        −{removed.toLocaleString("en-US")}
      </span>
      <span className="sr-only">
        {FOLDER_CHANGES_COPY.added(added)}, {FOLDER_CHANGES_COPY.removed(removed)}
      </span>
    </span>
  );
}

function FileRow({ file }: { file: ChangedFile }) {
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <>
      <span className="changes-status" data-status={file.status} aria-hidden="true">
        {FOLDER_CHANGES_COPY.letter(file.status)}
      </span>
      <span className="sr-only">{FOLDER_CHANGES_COPY.status(file.status)}:</span>{" "}
      <span className="changes-path">
        {/* The folder gives way first when there is no room; the file's own name is what tells rows apart. */}
        {cut > 0 && <span className="changes-folder">{shownCode(file.path.slice(0, cut))}</span>}
        <span className="changes-name">{shownCode(file.path.slice(cut))}</span>
      </span>{" "}
      {file.unshown ? (
        <span className="meta">{FOLDER_CHANGES_COPY.unshown[file.unshown]}</span>
      ) : (
        <LineCounts added={file.added ?? 0} removed={file.removed ?? 0} />
      )}
    </>
  );
}

interface ChangedFilesProps {
  files: readonly ChangedFile[];
  chosen: string | null;
  onChoose: (path: string) => void;
}

/**
 * The changed files: one stop in the Tab order, with Up, Down, Home and End between them, and Enter or a click to
 * choose one. The list can change under the user: focus stays on its file, or goes to the file now in its place.
 */
export const ChangedFiles = memo(function ChangedFiles({ files, chosen, onChoose }: ChangedFilesProps) {
  const list = useRef<HTMLUListElement>(null);
  // The file the arrow keys are on; and, while focus is in the list, where that file is, in case it goes.
  const [at, setAt] = useState<string | null>(null);
  const focused = useRef<number | null>(null);
  const has = (path: string | null) => files.some((f) => f.path === path);
  const stop = has(at) ? at : has(chosen) ? chosen : files[0]?.path;
  const focusRow = (index: number) =>
    list.current?.querySelectorAll<HTMLElement>("[data-control=row]")[Math.min(index, files.length - 1)]?.focus();

  useLayoutEffect(() => {
    // The browser drops focus without a blur when the focused row is removed.
    if (focused.current === null) return;
    const now = files.findIndex((f) => f.path === at);
    if (now >= 0) focused.current = now;
    else if (document.activeElement === document.body) focusRow(focused.current);
  });

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: files.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to >= 0) focusRow(to);
  };

  return (
    <ul ref={list} className="changes-list" aria-label={FOLDER_CHANGES_COPY.list}>
      {files.map((file, index) => (
        <li key={file.path}>
          <button
            type="button"
            className="changes-row"
            data-control="row"
            tabIndex={file.path === stop ? 0 : -1}
            aria-current={file.path === chosen ? "true" : undefined}
            title={shownCode(file.path)}
            onFocus={() => {
              focused.current = index;
              setAt(file.path);
            }}
            onBlur={() => (focused.current = null)}
            onKeyDown={(e) => onKeyDown(e, index)}
            onClick={() => onChoose(file.path)}
          >
            <FileRow file={file} />
          </button>
        </li>
      ))}
    </ul>
  );
});
