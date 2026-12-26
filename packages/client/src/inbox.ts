/**
 * The Inbox bridge (STORY-7): the approvals and questions that have waited on the user past the Inbox wait, and a
 * stream of each as it is asked, which the host turns into a desktop notification. Deciding is not here: the Inbox
 * answers through the chat bridge's `approve` and `answer`, so it is never a second way to decide.
 */
import {
  EMPTY_INBOX,
  normalizeInbox,
  normalizeInboxItem,
  type Inbox,
  type InboxItem,
  type KnowledgeItem,
} from "@featra/work-format/inbox";
import type { ReviewedChange } from "@featra/work-format";
import { errorMessage, isRecord } from "@featra/work-format/guards";
import type { ServerClient } from "./server-client.ts";

export type { Inbox, InboxItem, KnowledgeItem };

/** What the Inbox's Approve of a merged story's knowledge did (STORY-99), or why it was refused. */
export type KnowledgeApproved =
  | { ok: true; written: number; unfit: number; note?: string }
  | { ok: false; error: string };
/** What Dismiss of an Inbox item did, or why it was refused. */
export type Dismissed = { ok: true } | { ok: false; error: string };

/** What an Inbox watch hears: the requests past the wait, and why the list is out of date when it is. */
export interface InboxUpdate {
  inbox: Inbox;
  error: string | null;
}

export interface InboxBridge {
  /** Calls back with the Inbox of the project (every open project when `dir` is null) at `waitMs` now and on every change; returns the stop. */
  watch: (dir: string | null, waitMs: number, listener: (update: InboxUpdate) => void) => () => void;
  /** Calls back with each request a chat of the project (any open project when `dir` is null) asks, as it is asked, whatever the wait; returns the stop. */
  asked: (dir: string | null, listener: (item: InboxItem) => void) => () => void;
  /** Writes the finished work's knowledge changes `review` keeps, as reworded (STORY-99). */
  approveKnowledge: (dir: string, id: string, review: ReviewedChange[]) => Promise<KnowledgeApproved>;
  /** Drops every knowledge change waiting on the finished work (STORY-99). */
  dismissKnowledge: (dir: string, id: string) => Promise<Dismissed>;
  /** Drops what a merge of story `id` on GitHub left to say (BUG-94). */
  dismissOutside: (dir: string, id: string) => Promise<Dismissed>;
}

/** What the page tells the host about the requests that arrive and what the host tells the page back. */
export interface NotificationsBridge {
  /** A request just arrived. The host notifies when the setting is on and Featra isn't focused. */
  asked: (item: InboxItem) => void;
  /** Calls back with the chat a clicked notification names, and its project; returns the stop. */
  onOpenChat: (listener: (chat: string, project?: string) => void) => () => void;
}

export const INBOX_COPY = {
  title: "Inbox",
  empty: "Nothing is waiting for you.",
  /** What the Inbox will hold, on its empty page (STORY-80). */
  emptyHelp: "Questions and approvals from your agents show up here.",
  count: (n: number) => `${n} waiting`,
  list: "Waiting for you",
  approval: "Approval",
  question: "Question",
  openChat: "Open chat",
  waiting: "waiting",
} as const;

/** The bridge's Inbox methods over the server client. */
export function serverInbox(server: ServerClient): InboxBridge {
  const dismiss = (method: "knowledge.dismiss" | "outside.dismiss") => (dir: string, id: string) =>
    server.call(method, { dir, id }).then(
      (): Dismissed => ({ ok: true }),
      (err: unknown): Dismissed => ({ ok: false, error: errorMessage(err) }),
    );
  return {
    watch(dir, waitMs, listener) {
      let inbox = EMPTY_INBOX;
      return server.watch("inbox.watch", dir === null ? { waitMs } : { dir, waitMs }, {
        data: (raw) => {
          inbox = normalizeInbox(raw);
          listener({ inbox, error: null });
        },
        error: (message) => listener({ inbox, error: message }),
      });
    },
    approveKnowledge: (dir, id, review) =>
      server.call("knowledge.approve", { dir, id, review }).then(
        (r): KnowledgeApproved => {
          const note = isRecord(r) && typeof r.note === "string" ? { note: r.note } : {};
          return { ok: true, written: countOf(r, "written"), unfit: countOf(r, "unfit"), ...note };
        },
        (err: unknown): KnowledgeApproved => ({ ok: false, error: errorMessage(err) }),
      ),
    dismissKnowledge: dismiss("knowledge.dismiss"),
    dismissOutside: dismiss("outside.dismiss"),
    asked(dir, listener) {
      return server.watch("inbox.asked", dir === null ? {} : { dir }, {
        // The answer to the watch is null; each push is one request.
        data: (raw) => {
          const item = normalizeInboxItem(raw);
          if (item) listener(item);
        },
        error: () => {},
      });
    },
  };
}

/** A browser tab has no folders, so nothing is waiting. */
export function noInbox(): InboxBridge {
  return {
    watch(_dir, _waitMs, listener) {
      listener({ inbox: EMPTY_INBOX, error: null });
      return () => {};
    },
    asked: () => () => {},
    approveKnowledge: () => Promise.resolve({ ok: false, error: NO_FOLDERS }),
    dismissKnowledge: () => Promise.resolve({ ok: false, error: NO_FOLDERS }),
    // Nothing is ever listed here, so there is nothing to dismiss.
    dismissOutside: () => Promise.resolve({ ok: true }),
  };
}

/** A count of the server's answer, or 0 when it hasn't one. */
const countOf = (r: unknown, key: string): number => (isRecord(r) && typeof r[key] === "number" ? r[key] : 0);

const NO_FOLDERS = "Reviewing knowledge needs the desktop app.";

export function noNotifications(): NotificationsBridge {
  return { asked() {}, onOpenChat: () => () => {} };
}
