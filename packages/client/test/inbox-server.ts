// The local server's Inbox side, as a fake: the requests its chats ask, held with when they were asked on a clock the
// test moves by hand. Which are due, and what an answer closes, are work-format's real rules (`dueItems`, `nextAsks`
// through the chat row); only the clock and the socket are faked.
import { act } from "react";
import {
  dueItems,
  type Ask,
  type ChatEvent,
  type InboxItem,
  type OutsideItem,
  type PendingAsk,
  type ReadyItem,
  type StalledItem,
} from "@featra/work-format";
import { noInbox, type InboxBridge, type InboxUpdate } from "../src/inbox.ts";
import { firstUpdate } from "./first-update.ts";

/** What the Inbox shows of the chat a request belongs to. */
export interface ChatFacts {
  id: string;
  dir: string;
  chatName: string;
  card?: string;
}

interface Watcher {
  /** The project watched, or null for every one. */
  dir: string | null;
  wait: number;
  listener: (u: InboxUpdate) => void;
  /** The requests last sent, so a push comes only when they change. */
  sent: string | null;
}

const keyOf = (chat: string, ask: string) => `${chat}:${ask}`;

export function fakeInboxServer() {
  /** Each watch opened, with its wait: a changed setting shows as a new one. */
  const watches: { dir: string | null; wait: number }[] = [];
  let now = 0;
  const held = new Map<string, PendingAsk & { dir: string }>();
  const watchers = new Set<Watcher>();
  const askedListeners = new Set<{ dir: string | null; listener: (item: InboxItem) => void }>();
  const itemsOf = (w: Watcher) =>
    dueItems(
      [...held.values()].filter((p) => w.dir === null || p.dir === w.dir),
      w.wait,
      now,
    );
  /**
   * The features ready to test across the projects (STORY-93), and those whose Tester couldn't start (BUG-66), as the
   * server's UAT service tells them.
   */
  let ready: ReadyItem[] = [];
  let stalled: StalledItem[] = [];
  /** What merges on GitHub outside Featra left to say (BUG-94), and why the server refuses to drop one, if it does. */
  let outside: OutsideItem[] = [];
  let dismissRefused: string | null = null;
  const send = (w: Watcher) => {
    const items = itemsOf(w);
    const mine = <T extends { project: string }>(list: T[]) =>
      list.filter((r) => w.dir === null || r.project === w.dir);
    const [r, s, o] = [mine(ready), mine(stalled), mine(outside)];
    const ids = JSON.stringify([items.map((i) => keyOf(i.chat, i.request.id)), r, s, o]);
    if (ids === w.sent) return;
    w.sent = ids;
    w.listener({
      inbox: {
        items,
        ...(r.length ? { ready: r } : {}),
        ...(s.length ? { stalled: s } : {}),
        ...(o.length ? { outside: o } : {}),
      },
      error: null,
    });
  };
  const tellAll = () =>
    act(() => {
      for (const w of watchers) send(w);
    });
  const bridge: InboxBridge = {
    ...noInbox(),
    async dismissOutside(dir, id) {
      if (dismissRefused !== null) return { ok: false, error: dismissRefused };
      outside = outside.filter((o) => o.project !== dir || o.story !== id);
      tellAll();
      return { ok: true };
    },
    watch(dir, wait, listener) {
      watches.push({ dir, wait });
      const w: Watcher = { dir, wait, listener, sent: null };
      watchers.add(w);
      return firstUpdate(
        () => send(w),
        () => void watchers.delete(w),
      );
    },
    asked(dir, listener) {
      const entry = { dir, listener };
      askedListeners.add(entry);
      return () => void askedListeners.delete(entry);
    },
  };
  return {
    bridge,
    /** A chat recorded `event`; `open` are the requests it still waits on after it. */
    heard(chat: ChatFacts, event: ChatEvent, open: readonly Ask[]) {
      if (event.type === "approval" || event.type === "question") {
        const base = {
          chat: chat.id,
          chatName: chat.chatName,
          ...(chat.card ? { card: chat.card } : {}),
          project: chat.dir,
        };
        held.set(keyOf(chat.id, event.id), { ...base, request: event, at: now, dir: chat.dir });
        const since = new Date(now).toISOString();
        for (const l of askedListeners)
          if (l.dir === null || l.dir === chat.dir) l.listener({ ...base, request: event, since });
      }
      const stillOpen = new Set(open.map((a) => keyOf(chat.id, a.id)));
      for (const [key, p] of held) if (p.chat === chat.id && !stillOpen.has(key)) held.delete(key);
      for (const w of watchers) send(w);
    },
    /** The server's clock moves on; what has now waited long enough comes to the Inbox. */
    advance: (ms: number) =>
      act(() => {
        now += ms;
        for (const w of watchers) send(w);
      }),
    /** The Tester saved a feature's scenarios: the server tells the Inbox the features ready to test. */
    ready: (items: ReadyItem[]) => {
      ready = items;
      tellAll();
    },
    /** Git refused to record a Tester's start, or a start was recorded since: the server tells the Inbox (BUG-66). */
    stalled: (items: StalledItem[]) => {
      stalled = items;
      tellAll();
    },
    /** The server tells the Inbox what merges on GitHub left to say; its Dismiss fails with `refused`, if given. */
    outside: (items: OutsideItem[], refused: string | null = null) => {
      outside = items;
      dismissRefused = refused;
      tellAll();
    },
    watching: () => watchers.size,
    watches,
  };
}
