import { useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ComposerDraft } from "../../annotation-draft.ts";
import type { ChangesBridge } from "../../changes-bridge.ts";
import { followComments, type CommentNote } from "../../line-comment-draft.ts";
import { ComposerDraftsContext } from "../chat/composer-drafts.ts";
import { versionOf } from "./useChanges.ts";

const noWatch = () => () => {};

/** The comments in chat `chat`'s draft and the one being written (STORY-101), live, with how to change them. */
export function useLineNotes(chat: string) {
  const drafts = useContext(ComposerDraftsContext);
  const subscribe = useCallback(
    (listener: () => void) => (drafts ? drafts.watch(chat, listener) : noWatch()),
    [drafts, chat],
  );
  const comments = useSyncExternalStore(subscribe, () => drafts?.get(chat).comments);
  const note = useSyncExternalStore(subscribe, () => drafts?.note(chat) ?? null);
  const change = useMemo(
    () => ({
      draft: (next: (now: ComposerDraft) => ComposerDraft) => drafts?.set(chat, next(drafts.get(chat))),
      note: (next: CommentNote | null) => drafts?.setNote(chat, next),
    }),
    [drafts, chat],
  );
  return { comments, note, change };
}

/**
 * Keeps the draft's comments with their code while the chat shows and has any (STORY-101, ADR 0079): it follows the
 * chat's folder, and reads the changes of each commented file again when they may differ. A story merged meanwhile has
 * no changes of its own any more, so its comments stay as they were.
 */
export function useCommentPlaces(bridge: ChangesBridge, chat: string) {
  const drafts = useContext(ComposerDraftsContext);
  const subscribe = useCallback(
    (listener: () => void) => (drafts ? drafts.watch(chat, listener) : noWatch()),
    [drafts, chat],
  );
  // As text, so it is the same until another file gets a comment or loses its last.
  const files = useSyncExternalStore(subscribe, () =>
    [...new Set(drafts?.get(chat).comments?.map((c) => c.path))].toSorted().join("\0"),
  );
  useEffect(() => {
    if (!drafts || !files) return () => {};
    const paths = files.split("\0");
    const read = new Map<string, string>();
    let live = true;
    const place = (path: string, hunks: Parameters<typeof followComments>[2]) => {
      const now = drafts.get(chat);
      const next = followComments(now, path, hunks);
      if (next !== now) drafts.set(chat, next);
    };
    const stop = bridge.watch(chat, ({ changes }) => {
      if (changes?.state !== "files" || changes.scope.kind === "merged") return;
      for (const path of paths) {
        const file = changes.files.find((f) => f.path === path);
        // Past the list's limit, a file can have changes without being in it.
        const gone = !file && changes.total.files === changes.files.length;
        const version = file ? versionOf(changes.base, file) : `${gone} ${changes.base}`;
        // The lines of a file that is binary or too large can't be read, so nothing is said of them.
        if (read.get(path) === version || file?.unshown) continue;
        read.set(path, version);
        if (gone) {
          place(path, []);
          continue;
        }
        void bridge.file(chat, path).then((result) => {
          // Overtaken by a later version, or left: that one's answer counts.
          if (!live || read.get(path) !== version) return;
          if (!result.ok) read.delete(path);
          else if (result.patch.state === "lines") place(path, result.patch.rounds.flat());
          else if (result.patch.state === "none") place(path, []);
        });
      }
    });
    return () => {
      live = false;
      stop();
    };
  }, [drafts, bridge, chat, files]);
}
