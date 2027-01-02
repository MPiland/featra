import { FOLDER_CHANGES_COPY, type ChangedFile, type FilePatch } from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";
import type { ChangesBridge } from "../../changes-bridge.ts";
import { Button } from "../controls/Button.tsx";
import { PatchView, type Commenting } from "./PatchView.tsx";
import { useFilePatch, versionOf } from "./useChanges.ts";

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
  commenting: Commenting;
}

/** One with no lines to show still shows the comments made on some. */
const NO_ROUNDS: FilePatch extends infer P ? (P extends { rounds: infer R } ? R : never) : never = [];

/** The chosen file's changes, line by line, or why there are none to show. Mounted once per file. */
export function FileChanges({ bridge, id, path, file, complete, base, commenting }: FileChangesProps) {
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
      {patch && (
        <PatchView path={path} rounds={patch.state === "lines" ? patch.rounds : NO_ROUNDS} commenting={commenting} />
      )}
    </div>
  );
}
