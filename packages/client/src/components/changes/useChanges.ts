import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangedFile, FilePatch } from "@featra/work-format/folder-changes";
import type { ChangesBridge, ChangesUpdate } from "../../changes-bridge.ts";

const LOADING: ChangesUpdate = { changes: null, error: null };

/** What the folder of chat `id` changed, live while mounted: the server reads the folder only while this watches. */
export function useChanges(bridge: ChangesBridge, id: string): ChangesUpdate {
  const [update, setUpdate] = useState(LOADING);
  useEffect(() => bridge.watch(id, setUpdate), [bridge, id]);
  return update;
}

export interface PatchState {
  /** Null until the first answer. A later one replaces it once it comes, so the lines don't blink away. */
  patch: FilePatch | null;
  error: string | null;
}

const NONE: PatchState = { patch: null, error: null };

/**
 * The changed lines of the file at `path`, read again each time `version` changes: the list says so when the file or
 * what it is compared with did. `retry` asks once more after an error. `known` is what the list already says of it, in
 * place of asking.
 */
export function useFilePatch(bridge: ChangesBridge, id: string, path: string, version: string, known?: FilePatch) {
  const [state, setState] = useState(NONE);
  const [tries, setTries] = useState(0);
  const turns = useRef({ asked: 0, answered: 0 });
  const asked = known ? null : `${tries} ${version}`;
  useEffect(() => {
    if (asked === null) return undefined;
    // An answer counts unless a later question's has come: dropping every overtaken one would show nothing new of a
    // file that changes faster than it is read.
    const turn = (turns.current.asked += 1);
    void bridge.file(id, path).then((result) => {
      if (turn < turns.current.answered) return;
      turns.current.answered = turn;
      setState((last) =>
        result.ok ? { patch: result.patch, error: null } : { patch: last.patch, error: result.error },
      );
    });
    return undefined;
  }, [bridge, id, path, asked]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  return { ...(known ? { patch: known, error: null } : state), retry };
}

/** Differs whenever the lines of `file` may, against the commit `base`. */
export const versionOf = (base: string, file: ChangedFile): string =>
  [base, file.status, file.mark, file.added, file.removed].join(" ");
