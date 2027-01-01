/**
 * The server's side of the Changes pane, as a fake (STORY-26): each chat's folder as the test last said it changed, and
 * its files' lines. Both go through the client's real reading of the server's answers.
 */
import { act } from "react";
import type { ChangedFile, ChangesScope, FilePatch, FolderChanges } from "@featra/work-format/folder-changes";
import { filePatch, newFileHunks, parsePatch } from "@featra/work-format/diff-text";
import type { ChangesBridge, ChangesUpdate } from "../src/changes-bridge.ts";
import { firstUpdate } from "./first-update.ts";
import { gate } from "./gate.ts";

export const STORY_SCOPE: ChangesScope = { kind: "story", branch: "feature/14-session-panes" };

/** A changed file; its mark is made of what the test gives, so a changed file is one with other values. */
export const changed = (path: string, over: Partial<ChangedFile> = {}): ChangedFile => ({
  path,
  status: "modified",
  added: 1,
  removed: 1,
  unshown: null,
  mark: "",
  ...over,
});

export const listed = (files: ChangedFile[], scope: ChangesScope = STORY_SCOPE, base = "base"): FolderChanges => ({
  state: "files",
  scope,
  base,
  files,
  total: {
    files: files.length,
    added: files.reduce((n, f) => n + (f.added ?? 0), 0),
    removed: files.reduce((n, f) => n + (f.removed ?? 0), 0),
  },
});

/** A new file's lines, and a patch as git prints it, read by the real parser. */
export const newFile = (text: string): FilePatch => filePatch([newFileHunks(text)], false);
export const patchOf = (...rounds: string[]): FilePatch => filePatch(rounds.map(parsePatch), false);

export function fakeChanges(calls: string[]) {
  const watchers = new Map<string, Set<(u: ChangesUpdate) => void>>();
  const now = new Map<string, ChangesUpdate>();
  let held = Promise.resolve();
  const patches = new Map<string, FilePatch | string>();
  const of = (id: string) => now.get(id) ?? { changes: listed([]), error: null };
  const bridge: ChangesBridge = {
    watch(id, listener) {
      const set = watchers.get(id) ?? new Set();
      watchers.set(id, set.add(listener));
      return firstUpdate(
        () => listener(of(id)),
        () => void set.delete(listener),
      );
    },
    async file(id, path) {
      calls.push(`changes.file:${id}:${path}`);
      const patch = patches.get(path) ?? { state: "none" };
      await held;
      return typeof patch === "string" ? { ok: false, error: patch } : { ok: true, patch };
    },
  };
  const push = (id: string, update: ChangesUpdate) => {
    now.set(id, update);
    for (const l of watchers.get(id) ?? []) l(update);
  };
  return {
    bridge,
    /** The folder of chat `id` changed: what the server pushes to whoever watches, and answers to who starts to. */
    push: (id: string, changes: FolderChanges) => act(() => push(id, { changes, error: null })),
    /** The connection drops: the last list stays, with why it is out of date. */
    drop: (id: string, error: string) => act(() => push(id, { changes: now.get(id)?.changes ?? null, error })),
    /** What a file's lines are from now on; a text is why they can't be read. */
    patch: (path: string, patch: FilePatch | string) => void patches.set(path, patch),
    /** Files asked for from now on answer only once this is called. */
    hold: () => {
      const waiting = gate();
      held = waiting.opened;
      return () => act(async () => waiting.open());
    },
    /** How many panes follow chat `id`'s folder. */
    watching: (id: string) => watchers.get(id)?.size ?? 0,
  };
}
