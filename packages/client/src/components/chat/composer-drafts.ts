/**
 * Drafts on their way into a chat's composer (STORY-76): Send puts one here for its chat and opens that chat; the
 * chat's composer takes it as it mounts, or at once if it is already showing, and adds it to what it holds. Nothing is
 * sent until the user sends it from the composer. One store for the window, so the Browser pane of one view reaches
 * the composer of another.
 */
import { createContext, useContext, useEffect, useRef } from "react";
import type { ComposerDraft } from "../../annotation-draft.ts";

export interface ComposerDrafts {
  /** Adds a draft for `chat`: after any it has not yet taken. */
  put: (chat: string, draft: ComposerDraft) => void;
  /** The drafts waiting for `chat`, as one, and forgets them; null when none wait. */
  take: (chat: string) => ComposerDraft | null;
  /** Calls back when a draft is put for `chat`; returns the unsubscribe. */
  watch: (chat: string, listener: () => void) => () => void;
}

/** Two drafts as one: their texts a paragraph apart, their images in order. */
export const joinDrafts = (a: ComposerDraft, b: ComposerDraft): ComposerDraft => ({
  text: [a.text, b.text].filter((t) => t.trim()).join("\n\n"),
  images: [...a.images, ...b.images],
});

export function createComposerDrafts(): ComposerDrafts {
  const waiting = new Map<string, ComposerDraft>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    put(chat, draft) {
      const before = waiting.get(chat);
      waiting.set(chat, before ? joinDrafts(before, draft) : draft);
      for (const l of listeners.get(chat) ?? []) l();
    },
    take(chat) {
      const draft = waiting.get(chat) ?? null;
      waiting.delete(chat);
      return draft;
    },
    watch(chat, listener) {
      const set = listeners.get(chat) ?? new Set();
      set.add(listener);
      listeners.set(chat, set);
      return () => void set.delete(listener);
    },
  };
}

/** The window's drafts; null outside the app (a composer then takes none). */
export const ComposerDraftsContext = createContext<ComposerDrafts | null>(null);

/** Hands `onDraft` each draft put for `chat`: those waiting as it mounts, then each as it is put. */
export function useDraftInbox(chat: string | undefined, onDraft: (draft: ComposerDraft) => void) {
  const drafts = useContext(ComposerDraftsContext);
  const handler = useRef(onDraft);
  // The latest callback, set before the subscription below runs (effects run in order).
  useEffect(() => {
    handler.current = onDraft;
  });
  useEffect(() => {
    if (!drafts || !chat) return undefined;
    const drain = () => {
      const draft = drafts.take(chat);
      if (draft) handler.current(draft);
    };
    drain();
    return drafts.watch(chat, drain);
  }, [drafts, chat]);
}
