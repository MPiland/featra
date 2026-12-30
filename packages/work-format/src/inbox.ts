/**
 * The Inbox (STORY-7): the approvals and questions that have waited on the user past the Inbox wait, each with its chat
 * and card. Pure, so the server decides what is due and the client reads what it sends with one copy of the rules.
 */
import { normalizeChatEvent, type ChatEvent } from "./chat-events.ts";
import { normalizeReviewItems, type KnowledgeReviewItem } from "./knowledge-review-types.ts";
import { isRecord } from "./utils/guards.ts";

/** An approval or a question: the two requests that block a turn until the user answers. */
export type InboxRequest = Extract<ChatEvent, { type: "approval" | "question" }>;

/** One request waiting on the user, with the chat it blocks. `since` is when it was asked (ISO 8601, the server's clock). */
export interface InboxItem {
  chat: string;
  chatName: string;
  /** The card the chat works on, when it was started from one. */
  card?: string;
  request: InboxRequest;
  since: string;
  /** The folder of the project the chat is in. The server sets it, so one Inbox can span projects. */
  project?: string;
}

/** A feature whose UAT scenarios are saved, so it is ready to test (STORY-93). `since` is when they were saved. */
export interface ReadyItem {
  project: string;
  feature: string;
  title: string;
  since: string;
}

/**
 * A feature at UAT whose Tester couldn't start because git refused the commit that records it (BUG-66): its start, or
 * a start that failed, so the branch would say a Tester is on it while none is. `why` is git's reason as git printed
 * it (`stalledReason`); `since` is when. The user's Try again starts the Tester.
 */
export interface StalledItem {
  project: string;
  feature: string;
  title: string;
  why: string;
  since: string;
}

/** The most lines of git's reason a stalled item keeps: a commit hook such as commitlint can print many. */
export const STALLED_REASON_LINES = 6;

/**
 * Git's reason as a stalled item keeps it: its non-blank lines, the last STALLED_REASON_LINES after "…" for more, as a
 * hook or gate says what went wrong last.
 */
export function stalledReason(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim());
  const shown = lines.length > STALLED_REASON_LINES ? ["…", ...lines.slice(-STALLED_REASON_LINES)] : lines;
  return shown.join("\n");
}

/**
 * A merged story's knowledge changes waiting for the user's review (STORY-99): its card, on the branch it merged into
 * (a bug's arrive with STORY-100), and the changes as the Accept view lists them. `since` is the card's last change.
 */
export interface KnowledgeItem {
  project: string;
  card: string;
  title: string;
  since: string;
  changes: KnowledgeReviewItem[];
}

/**
 * A story whose PR was merged on GitHub outside Featra, with what the user has to know of it (BUG-94, BUG-100): what
 * couldn't be removed, or what in its folder keeps it from showing as merged. `since` is when that was first found.
 */
export interface OutsideItem {
  project: string;
  story: string;
  title: string;
  since: string;
  notes: string[];
  /** What it is, where that isn't a merge on GitHub: a feature's that its base reverted since (BUG-124). */
  kind?: string;
}

/**
 * What `inbox.watch` answers and pushes: the requests past the wait, oldest first, the features ready to test, when
 * any is (STORY-93), the features whose Tester couldn't start (BUG-66), the knowledge waiting for review, when any
 * does (STORY-99), and the stories merged on GitHub that left something to say (BUG-94).
 */
export interface Inbox {
  items: InboxItem[];
  ready?: ReadyItem[];
  stalled?: StalledItem[];
  knowledge?: KnowledgeItem[];
  outside?: OutsideItem[];
}

export const EMPTY_INBOX: Inbox = { items: [] };

/** How long a request waits in its chat before it is also in the Inbox, until the user sets another (Settings > General). */
export const DEFAULT_INBOX_WAIT_MINUTES = 10;
/** The shortest and longest wait Settings takes: a second (for tests that mustn't sleep) and a day. */
export const MIN_INBOX_WAIT_MINUTES = 1 / 60;
export const MAX_INBOX_WAIT_MINUTES = 24 * 60;

/** A wait read from settings: a number of minutes in range, else the default. */
export function normalizeWaitMinutes(raw: unknown): number {
  return typeof raw === "number" && raw >= MIN_INBOX_WAIT_MINUTES && raw <= MAX_INBOX_WAIT_MINUTES
    ? raw
    : DEFAULT_INBOX_WAIT_MINUTES;
}

export const waitMs = (minutes: number): number => Math.round(minutes * 60_000);

/** A request the server holds: the item, with the moment it was asked as server-clock milliseconds. */
export interface PendingAsk extends Omit<InboxItem, "since"> {
  at: number;
}

const byAge = (a: PendingAsk, b: PendingAsk) => a.at - b.at || a.chat.localeCompare(b.chat);

/** The requests that have waited at least `wait` ms at `now`, oldest first. */
export function dueItems(pending: Iterable<PendingAsk>, wait: number, now: number): InboxItem[] {
  return [...pending]
    .filter((p) => now - p.at >= wait)
    .toSorted(byAge)
    .map(({ chat, chatName, card, request, at, project }) => {
      const item: InboxItem = { chat, chatName, request, since: new Date(at).toISOString() };
      if (card) item.card = card;
      if (project) item.project = project;
      return item;
    });
}

/** Milliseconds until the next request comes due, or null when none is still waiting to. */
export function nextDueIn(pending: Iterable<PendingAsk>, wait: number, now: number): number | null {
  let soonest: number | null = null;
  for (const p of pending) {
    const left = p.at + wait - now;
    if (left > 0 && (soonest === null || left < soonest)) soonest = left;
  }
  return soonest;
}

/** The `{ dir?, waitMs }` params of `inbox.watch`, or null. Without a `dir` the watch covers every open project. */
export function inboxParams(params: unknown): { dir?: string; waitMs: number } | null {
  if (!isRecord(params)) return null;
  if (params.dir !== undefined && (typeof params.dir !== "string" || !params.dir)) return null;
  const ms = params.waitMs;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0 || ms > waitMs(MAX_INBOX_WAIT_MINUTES)) return null;
  return { ...(params.dir === undefined ? {} : { dir: params.dir }), waitMs: ms };
}

/** The optional `{ dir }` of `inbox.asked`: null when it isn't one, `{}` for every open project. */
export function askedParams(params: unknown): { dir?: string } | null {
  if (params === undefined || params === null) return {};
  if (!isRecord(params) || params.dir === undefined) return {};
  return typeof params.dir === "string" && params.dir ? { dir: params.dir } : null;
}

/** An item read from the socket, or null when it isn't one. */
export function normalizeInboxItem(raw: unknown): InboxItem | null {
  if (!isRecord(raw)) return null;
  const request = normalizeChatEvent(raw.request);
  const { chat, chatName, card, since, project } = raw;
  if (request?.type !== "approval" && request?.type !== "question") return null;
  if (typeof chat !== "string" || !chat || typeof chatName !== "string" || typeof since !== "string") return null;
  return {
    chat,
    chatName,
    ...(typeof card === "string" && card ? { card } : {}),
    request,
    since,
    ...(typeof project === "string" && project ? { project } : {}),
  };
}

const filled = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** A ready item read from the socket, or null when it isn't one. */
export function normalizeReadyItem(raw: unknown): ReadyItem | null {
  if (!isRecord(raw)) return null;
  const { project, feature, title, since } = raw;
  return filled(project) && filled(feature) && typeof title === "string" && filled(since)
    ? { project, feature, title, since }
    : null;
}

/** A stalled Tester's item read from the socket, or null when it isn't one. */
export function normalizeStalledItem(raw: unknown): StalledItem | null {
  if (!isRecord(raw)) return null;
  const { project, feature, title, why, since } = raw;
  return filled(project) && filled(feature) && typeof title === "string" && filled(why) && filled(since)
    ? { project, feature, title, why, since }
    : null;
}

/** A knowledge item read from the socket, or null when it isn't one or lists no change. */
export function normalizeKnowledgeItem(raw: unknown): KnowledgeItem | null {
  if (!isRecord(raw)) return null;
  const { project, card, title, since } = raw;
  const changes = normalizeReviewItems(raw.changes);
  return filled(project) && filled(card) && typeof title === "string" && filled(since) && changes.length
    ? { project, card, title, since, changes }
    : null;
}

/** A story merged outside Featra read from the socket, or null when it isn't one or says nothing. */
export function normalizeOutsideItem(raw: unknown): OutsideItem | null {
  if (!isRecord(raw)) return null;
  const { project, story, title, since, kind } = raw;
  const notes = Array.isArray(raw.notes) ? raw.notes.filter(filled) : [];
  return filled(project) && filled(story) && typeof title === "string" && filled(since) && notes.length
    ? { project, story, title, since, notes, ...(filled(kind) ? { kind } : {}) }
    : null;
}

const listOf = <T>(raw: unknown, key: string, read: (item: unknown) => T | null): T[] =>
  (isRecord(raw) && Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []).map(read).filter((i): i is T => i !== null);

/** An inbox read from the socket; anything malformed in it is dropped. */
export function normalizeInbox(raw: unknown): Inbox {
  const ready = listOf(raw, "ready", normalizeReadyItem);
  const stalled = listOf(raw, "stalled", normalizeStalledItem);
  const knowledge = listOf(raw, "knowledge", normalizeKnowledgeItem);
  const outside = listOf(raw, "outside", normalizeOutsideItem);
  return {
    items: listOf(raw, "items", normalizeInboxItem),
    ...(ready.length ? { ready } : {}),
    ...(stalled.length ? { stalled } : {}),
    ...(knowledge.length ? { knowledge } : {}),
    ...(outside.length ? { outside } : {}),
  };
}
