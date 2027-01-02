/**
 * The window's unsent drafts (STORY-76, ADR 0049), one a chat: what its composer holds, kept here rather than in the
 * composer so it outlives it. The user can go to another chat and come back to it, until it is sent or discarded. Send
 * adds its annotations after those the chat's draft holds and opens the chat; nothing is sent until the user sends it
 * from the composer. Comments on changed lines (STORY-101) collect in the same draft. One store for the window, so the
 * Browser pane of one view reaches the composer of another.
 */
import { createContext, useCallback, useContext, useState, useSyncExternalStore } from "react";
import { draftAnnotations, nextNumber, type ComposerDraft } from "../../annotation-draft.ts";
import type { TakenAnnotations } from "../../annotations.ts";
import type { CommentNote } from "../../line-comment-draft.ts";

export interface ComposerDrafts {
  /** The chat's unsent draft: `EMPTY_DRAFT` when it has none. */
  get: (chat: string) => ComposerDraft;
  /** Keeps `draft` as the chat's draft, as the user writes it; an empty one forgets it (sent, or discarded). */
  set: (chat: string, draft: ComposerDraft) => void;
  /** Adds a Send's annotations after the chat's own, and marks it landed for the chat's composer to bring into view. */
  put: (chat: string, annotations: ComposerDraft["annotations"]) => void;
  /** Whether a draft was put for the chat since its composer last showed one. */
  landed: (chat: string) => boolean;
  /** The chat's composer has shown what landed. */
  seen: (chat: string) => void;
  /** The comment on changed lines the user is still writing in the chat (STORY-101), apart from its draft. */
  note: (chat: string) => CommentNote | null;
  setNote: (chat: string, note: CommentNote | null) => void;
  /** Calls back when the chat's draft or note changes; returns the unsubscribe. */
  watch: (chat: string, listener: () => void) => () => void;
}

export const EMPTY_DRAFT: ComposerDraft = { text: "", annotations: [] };

// A draft that only remembers the numbers it gave is kept: the next Send numbers on past them.
const isEmpty = (d: ComposerDraft) => !holdsAnything(d) && !d.highest;

/** Whether the draft has anything to send or to lose. */
export const holdsAnything = (d: ComposerDraft) =>
  Boolean(d.text || d.annotations.length || d.files?.length || d.comments?.length);

/**
 * Two drafts as one: their texts a paragraph apart, their annotations, files and comments in order, and the higher of
 * their numbers.
 */
export function joinDrafts(a: ComposerDraft, b: ComposerDraft): ComposerDraft {
  const files = [...(a.files ?? []), ...(b.files ?? [])];
  const comments = [...(a.comments ?? []), ...(b.comments ?? [])];
  const joined: ComposerDraft = {
    text: [a.text, b.text].filter((t) => t.trim()).join("\n\n"),
    annotations: [...a.annotations, ...b.annotations],
    ...(files.length ? { files } : {}),
    ...(comments.length ? { comments } : {}),
  };
  const highest = Math.max(a.highest ?? 0, b.highest ?? 0);
  return highest ? { ...joined, highest } : joined;
}

export function createComposerDrafts(): ComposerDrafts {
  const drafts = new Map<string, ComposerDraft>();
  const notes = new Map<string, CommentNote>();
  const landed = new Set<string>();
  const listeners = new Map<string, Set<() => void>>();
  const tell = (chat: string) => {
    for (const l of listeners.get(chat) ?? []) l();
  };
  const store: ComposerDrafts = {
    get: (chat) => drafts.get(chat) ?? EMPTY_DRAFT,
    set(chat, draft) {
      if (isEmpty(draft)) drafts.delete(chat);
      else drafts.set(chat, draft);
      tell(chat);
    },
    put(chat, annotations) {
      landed.add(chat);
      store.set(chat, joinDrafts(store.get(chat), { text: "", annotations }));
    },
    landed: (chat) => landed.has(chat),
    seen(chat) {
      if (landed.delete(chat)) tell(chat);
    },
    note: (chat) => notes.get(chat) ?? null,
    setNote(chat, note) {
      if (note) notes.set(chat, note);
      else notes.delete(chat);
      tell(chat);
    },
    watch(chat, listener) {
      const set = listeners.get(chat) ?? new Set();
      set.add(listener);
      listeners.set(chat, set);
      return () => void set.delete(listener);
    },
  };
  return store;
}

/**
 * Send into `chat`: the pane's annotations taken (`take` is given the number its first one gets, one past the
 * highest in the draft, so the screenshots are numbered and named on from those already there) and put after the
 * draft's own. False when the pane had none.
 */
export async function draftSend(
  drafts: ComposerDrafts,
  chat: string,
  take: (first: number) => Promise<TakenAnnotations>,
): Promise<boolean> {
  const first = nextNumber(drafts.get(chat));
  const taken = await take(first);
  if (!taken.list.length) return false;
  drafts.put(chat, draftAnnotations(taken, first));
  return true;
}

/** The window's drafts; null outside the app (a composer then keeps its own). */
export const ComposerDraftsContext = createContext<ComposerDrafts | null>(null);

type Update = ComposerDraft | ((now: ComposerDraft) => ComposerDraft);
const noWatch = () => () => {};

/**
 * A composer's draft: the chat's in the window's store, or the composer's own without a store or a chat. `landed` is
 * true while a draft Send put for the chat waits to be brought into view; `seen` says it was.
 */
export function useComposerDraft(chat: string | undefined) {
  const drafts = useContext(ComposerDraftsContext);
  const stored = drafts && chat ? drafts : null;
  const [own, setOwn] = useState<ComposerDraft>(EMPTY_DRAFT);
  const subscribe = useCallback(
    (listener: () => void) => (stored && chat ? stored.watch(chat, listener) : noWatch()),
    [stored, chat],
  );
  const draft = useSyncExternalStore(subscribe, () => (stored && chat ? stored.get(chat) : own));
  const landed = useSyncExternalStore(subscribe, () => (stored && chat ? stored.landed(chat) : false));
  const setDraft = useCallback(
    (update: Update) => {
      if (!stored || !chat) return setOwn(update);
      stored.set(chat, typeof update === "function" ? update(stored.get(chat)) : update);
    },
    [stored, chat],
  );
  const seen = useCallback(() => {
    if (stored && chat) stored.seen(chat);
  }, [stored, chat]);
  return { draft, setDraft, landed, seen };
}
