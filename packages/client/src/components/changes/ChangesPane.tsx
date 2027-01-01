import { useState } from "react";
import { FOLDER_CHANGES_COPY, type FolderChanges } from "@featra/work-format/folder-changes";
import { shownCode } from "@featra/work-format/hidden-characters";
import type { ChangesBridge } from "../../changes-bridge.ts";
import { DockedAside } from "../work/DockedAside.tsx";
import { ChangedFiles, LineCounts } from "./ChangedFiles.tsx";
import { FileChanges } from "./FileChanges.tsx";
import { useChanges } from "./useChanges.ts";

export interface ChangesPaneProps {
  bridge: ChangesBridge;
  /** The chat whose folder it shows. */
  id: string;
  paneId: string;
  /** In CSS px: chosen by the handle beside it. */
  width: number;
  focusOnOpen: boolean;
  onClose: () => void;
}

/** How much changed, and what it is compared with. */
function Summary({ changes }: { changes: Extract<FolderChanges, { state: "files" }> }) {
  const { scope, total } = changes;
  return (
    <div className="changes-summary">
      {total.files > 0 && (
        <span className="changes-total">
          {FOLDER_CHANGES_COPY.files(total.files)} <LineCounts added={total.added} removed={total.removed} />
        </span>
      )}
      <span className="changes-scope">{FOLDER_CHANGES_COPY.scope(scope)}</span>
      {scope.kind === "project" && <p className="changes-shared">{FOLDER_CHANGES_COPY.shared}</p>}
    </div>
  );
}

/**
 * The Changes pane (STORY-26, ADR 0078): the files a chat's folder changed, and the chosen one's changes line by line.
 * It follows the folder while it is open. The chosen file stays chosen while the list changes, and when it is no longer
 * in it: a file can come back with the agent's next edit.
 */
export function ChangesPane({ bridge, id, paneId, width, focusOnOpen, onClose }: ChangesPaneProps) {
  const { changes, error } = useChanges(bridge, id);
  const [chosen, setChosen] = useState<string | null>(null);
  const copy = FOLDER_CHANGES_COPY;
  let body;
  if (!changes) {
    body = !error && (
      <p className="changes-said" role="status">
        {copy.loading}
      </p>
    );
  } else if (changes.state !== "files") {
    body = (
      <p className="changes-said" role="status">
        {changes.state === "waiting" ? copy.waiting : `${copy.unreadable} ${changes.reason}`.trim()}
      </p>
    );
  } else {
    const { files, total, scope, base, inner } = changes;
    body = (
      <>
        <Summary changes={changes} />
        {files.length === 0 && (
          <p className="changes-said" role="status">
            {copy.empty[scope.kind]}
          </p>
        )}
        {files.length > 0 && (
          <div className="changes-files" data-split={chosen !== null}>
            <ChangedFiles files={files} chosen={chosen} onChoose={setChosen} />
            {total.files > files.length && (
              <p className="changes-more">
                {copy.more(total.files - files.length)}
                {total.uncounted ? ` ${copy.uncounted(total.uncounted)}` : ""}
              </p>
            )}
          </div>
        )}
        {inner && (
          <p className="changes-more">{copy.inner({ count: inner.count, paths: inner.paths.map(shownCode) })}</p>
        )}
        {chosen !== null && (
          <FileChanges
            key={chosen}
            bridge={bridge}
            id={id}
            path={chosen}
            file={files.find((f) => f.path === chosen)}
            complete={total.files === files.length}
            base={base}
          />
        )}
        {chosen === null && files.length > 0 && <p className="changes-hint">{copy.choose}</p>}
      </>
    );
  }
  return (
    <DockedAside
      paneId={paneId}
      label={copy.title}
      id={copy.title}
      closeLabel={copy.close}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
      width={width}
      busy={!changes && !error}
      className="changes-pane"
    >
      <div className="changes-body">
        {error && (
          <p className="changes-error" role="alert">
            {copy.retrying}
          </p>
        )}
        {body}
      </div>
    </DockedAside>
  );
}
