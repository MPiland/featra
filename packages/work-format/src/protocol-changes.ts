/** The Changes pane's requests (STORY-26, ADR 0078), part of protocol.ts's surface. */
import type { FilePatch, FolderChanges } from "./folder-changes.ts";
import { isRecord } from "./utils/guards.ts";

export interface ChangesMethods {
  /**
   * What the folder chat `id` works in changed; then, until `work.unwatch`, a `changes.view` push each time that
   * differs. The request's id names the watch.
   */
  "changes.watch": { params: { id: string }; result: FolderChanges };
  /** The changed lines of one file of that list. */
  "changes.file": { params: { id: string; path: string }; result: FilePatch };
}

/** The `{ id, path }` params of `changes.file`, or null. */
export function changesFileParams(params: unknown): { id: string; path: string } | null {
  if (!isRecord(params) || typeof params.id !== "string" || !params.id) return null;
  if (typeof params.path !== "string" || !params.path || params.path.includes("\0")) return null;
  return { id: params.id, path: params.path };
}
