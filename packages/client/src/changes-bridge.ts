/**
 * The Changes pane's bridge (STORY-26, ADR 0078): what a chat's folder changed, live from the server's `changes.watch`
 * while the pane is open, and one file's changed lines.
 */
import { errorMessage } from "@featra/work-format/guards";
import type { FilePatch, FolderChanges } from "@featra/work-format/folder-changes";
import { normalizeFilePatch, normalizeFolderChanges } from "@featra/work-format/folder-changes-read";
import type { ServerClient } from "./server-client.ts";

/** What a changes watch hears: the list now (null before the first), and why it is out of date when it is. */
export interface ChangesUpdate {
  changes: FolderChanges | null;
  error: string | null;
}

export type FilePatchResult = { ok: true; patch: FilePatch } | { ok: false; error: string };

export interface ChangesBridge {
  /** Calls back with what the folder of chat `id` changed, now and as it changes; returns the stop. */
  watch: (id: string, listener: (update: ChangesUpdate) => void) => () => void;
  /** The changed lines of the file at `path`, as the list names it. */
  file: (id: string, path: string) => Promise<FilePatchResult>;
}

/** An answer that isn't what was asked for. */
const UNREAD = "No changes in the answer.";

export function serverChanges(server: ServerClient): ChangesBridge {
  return {
    watch(id, listener) {
      let changes: FolderChanges | null = null;
      return server.watch(
        "changes.watch",
        { id },
        {
          data: (raw) => {
            changes = normalizeFolderChanges(raw);
            listener({ changes, error: null });
          },
          error: (message) => listener({ changes, error: message }),
        },
      );
    },
    file: (id, path) =>
      server.call("changes.file", { id, path }).then(
        (raw): FilePatchResult => {
          const patch = normalizeFilePatch(raw);
          return patch ? { ok: true, patch } : { ok: false, error: UNREAD };
        },
        (err: unknown): FilePatchResult => ({ ok: false, error: errorMessage(err) }),
      ),
  };
}

/** A browser tab has no chats, so no folders. */
export function noChanges(error: string): ChangesBridge {
  return {
    watch(_id, listener) {
      listener({ changes: null, error });
      return () => {};
    },
    file: async () => ({ ok: false, error }),
  };
}
