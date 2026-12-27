/**
 * What an agent may write to a card (STORY-10): pure rules over cards. A story session reports progress on its own card,
 * and a feature's Dev Lead on the cards of its feature: the stage up to the last one before Done, ticks, new tasks, a
 * note and links to evidence files. Everything is the agent's claim, so it is recorded as a `report` event by
 * `session:<chat>` and shows as Reported (ADR 0004); Done, Cancelled, a move back, and every other field stay with the user.
 * The server reads the owner's copy and writes the result; these decide.
 */
import { needsReview, draftedBy } from "./card-draft-guard.ts";
import { stageCategory } from "./config.ts";
import { appendHistory, setStatus } from "./history.ts";
import { designReviewEvent, designReviewGate } from "./design-review.ts";
import { evidenceFolder, evidenceLinkError } from "./evidence-link.ts";
import { REPORT_LIMITS, same, squash, type ReportInput } from "./card-report-input.ts";
import { stageCeiling } from "./review-stages.ts";
import type { Card, ProjectConfig } from "./types.ts";

export { stageCeiling } from "./review-stages.ts";

export { parseReportInput, REPORT_LIMITS, type CriterionReport, type ReportInput } from "./card-report-input.ts";

/** The card key that links a story's evidence folder. */
export const EVIDENCE_KEY = "evidence";

/** Who is calling: the chat, and the story it works on when it is a story session. */
export interface Reporter {
  chat: string;
  story: string | null;
  /** The Dev Lead chats a story's sessions nest under (the chats that spawned them). */
  leads?: (story: string) => readonly string[];
}

/** Why a report can't touch `card` at all, or null: it is Cancelled, Done or past the ceiling, which are the user's. */
export function reportCardError(card: Card, config: ProjectConfig): string | null {
  const names = config.stages.map((s) => s.name);
  const at = names.indexOf(card.status);
  if (at < 0) return `${card.id} is ${card.status}, which a report can't move.`;
  const ceiling = stageCeiling(config);
  return ceiling !== null && at > names.indexOf(ceiling)
    ? `${card.id} is ${card.status}: a report only changes a card up to ${ceiling}.`
    : null;
}

/** Why `card` can't move to `to` by a report, or null: forward only, and never past the ceiling, Cancelled or unknown. */
export function reportStageError(card: Card, to: string, config: ProjectConfig): string | null {
  const names = config.stages.map((s) => s.name);
  const target = names.find((n) => n.toLowerCase() === to.trim().toLowerCase());
  const ceiling = stageCeiling(config);
  if (!target) return `${to} isn't a stage you can move to; the stages are ${names.join(", ")}.`;
  const past = ceiling !== null && names.indexOf(target) > names.indexOf(ceiling);
  if (past || stageCategory(target, config) === "done") {
    return `Only the user moves ${card.id} to ${target}, once it is verified and accepted; move it to ${ceiling ?? "the last stage before it"}.`;
  }
  const from = names.indexOf(card.status);
  if (from < 0) return `${card.id} is ${card.status}, which a report can't move.`;
  return names.indexOf(target) < from ? `${card.id} is ${card.status}: a report only moves a story forward.` : null;
}

/** Why, when the card isn't there. */
export const REPORT_CARD_GONE = "That card is gone.";

/**
 * Why `who` may not update card `id`, or null when it may: the story's own latest session, or a Dev Lead of its feature
 * (the chat that drafted it, or the one the story's session nests under, which spawned it).
 */
export function reportAuthError(who: Reporter, id: string, cards: readonly Card[]): string | null {
  // First, as it needs no card: one whose folder is missing may not be shown (BUG-107).
  if (who.story !== null && id !== who.story) return `A story session can update only its own card, ${who.story}.`;
  const card = cards.find((c) => c.id === id);
  if (!card) return REPORT_CARD_GONE;
  if (who.story !== null) {
    const latest = card.sessions.at(-1);
    return latest === undefined || latest === who.chat
      ? null
      : `${id} has a newer session: this one can no longer update it.`;
  }
  const feature = cards.find((c) => c.id === card.parent);
  const lead = (feature !== undefined && draftedBy(feature) === who.chat) || (who.leads?.(id) ?? []).includes(who.chat);
  if (feature?.type !== "feature" || !lead) {
    return `${id} isn't yours to update: only its own story session and its feature's Dev Lead can.`;
  }
  return needsReview(feature) ? `${feature.id} is still a draft: revise it with draft_cards.` : null;
}

export interface ReportContext {
  config: ProjectConfig;
  /** The caller is a Dev Lead, not the story's own session: it reviews the story's screenshots (STORY-73). */
  lead?: boolean;
}

/** What a report did: the card as it is now, a short line for each change, and the evidence files it links. */
export interface Reported {
  card: Card;
  changes: string[];
  links: string[];
}
export type ReportResult = ({ ok: true } & Reported) | { ok: false; error: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quoted = (items: readonly { text: string }[]) => items.map((i) => `"${i.text}"`).join("; ") || "none";

/**
 * Ticks the items `wanted` names, each the first open one that reads so (else one already ticked); the ones that were
 * open are counted, `at` says which item each wanted text meant, and one that isn't there is why it fails.
 */
function ticked<T extends { text: string; done: boolean }>(
  items: readonly T[],
  wanted: readonly string[],
  what: string,
): { ok: true; items: T[]; count: number; at: number[] } | { ok: false; error: string } {
  let count = 0;
  const next = [...items];
  const at: number[] = [];
  for (const w of wanted) {
    const open = next.findIndex((i) => same(i.text, w) && !i.done);
    const any = open >= 0 ? open : next.findIndex((i) => same(i.text, w));
    const item = next[any];
    if (!item) {
      return {
        ok: false,
        error: `No ${what} reads "${w}" (case and spacing don't matter; at most ${REPORT_LIMITS.text} characters). It has: ${quoted(items)}.`,
      };
    }
    if (!item.done) {
      next[any] = { ...item, done: true };
      count += 1;
    }
    at.push(any);
  }
  return { ok: true, items: next, count, at };
}

const refuse = (error: string): ReportResult => ({ ok: false, error });

/** What one report changed, as the `report` event records it: only the delta, never a copy of the card. */
interface Delta {
  tasks?: string[];
  addTasks?: string[];
  criteria?: string[];
  evidence?: string[];
  pages?: string[];
  note?: string;
}

/** The card with the report applied, as `by` at `at` (`who` signs the note), or why it can't be. */
export function applyReport(
  card: Card,
  input: ReportInput,
  ctx: ReportContext,
  by: string,
  at: string,
  who: string,
): ReportResult {
  if (card.type !== "story" && card.type !== "bug") return refuse(`${card.id} isn't a story or a bug.`);
  const closed = reportCardError(card, ctx.config);
  if (closed !== null) return refuse(closed);
  const changes: string[] = [];
  const links: string[] = [];
  const delta: Delta = {};
  let next: Card = card;

  // The design review first, so the Dev Lead clears it and moves the story on in one call.
  if (input.designReview) {
    const review = designReviewEvent(card, input.designReview, ctx.config, ctx.lead === true);
    if (!review.ok) return refuse(review.error);
    if (review.to !== null) next = appendHistory(next, { at, field: "design-review", from: null, to: review.to, by });
    if (review.change !== null) changes.push(review.change);
  }
  if (input.stage && !same(input.stage, card.status)) {
    const why = reportStageError(card, input.stage, ctx.config);
    if (why !== null) return refuse(why);
    const to = ctx.config.stages.find((s) => same(s.name, input.stage ?? ""))?.name ?? input.stage;
    const waits = designReviewGate(next, to, ctx.config);
    if (waits !== null) return refuse(waits);
    next = setStatus(next, to, by, at);
    changes.push(`moved to ${to}`);
  }
  if (input.tasks?.length || input.addTasks?.length) {
    const ticks = ticked(card.tasks, input.tasks ?? [], "task");
    if (!ticks.ok) return refuse(ticks.error);
    const added = (input.addTasks ?? []).filter(
      (t, i, all) => !ticks.items.some((o) => same(o.text, t)) && all.findIndex((o) => same(o, t)) === i,
    );
    if (ticks.count || added.length) {
      next = { ...next, tasks: [...ticks.items, ...added.map((t) => ({ text: t, done: false }))] };
      if (ticks.count) {
        changes.push(`ticked ${plural(ticks.count, "task")}`);
        delta.tasks = (input.tasks ?? []).filter((_, i) => !card.tasks[ticks.at[i] ?? -1]?.done);
      }
      if (added.length) {
        changes.push(`added ${plural(added.length, "task")}`);
        delta.addTasks = added;
      }
    }
  }
  if (input.criteria?.length) {
    const wanted = input.criteria;
    const ticks = ticked(
      card.acs,
      wanted.map((c) => c.criterion),
      "criterion",
    );
    if (!ticks.ok) return refuse(ticks.error);
    let acs = ticks.items;
    const linked: string[] = [];
    const pages: string[] = [];
    for (const [n, { evidence, page }] of wanted.entries()) {
      // The page Featra captures for it on the move to review (STORY-25).
      const p = ticks.at[n] ?? -1;
      if (page !== undefined && acs[p] && acs[p].page !== page) {
        acs = acs.map((a, j) => (j === p ? { ...a, page } : a));
        pages.push(page);
      }
      if (!evidence) continue;
      const why = evidenceLinkError(card, evidence);
      if (why !== null) return refuse(why);
      // The same criterion that was ticked, even when another one reads the same.
      const i = ticks.at[n] ?? -1;
      if (acs[i]?.evidence !== evidence) linked.push(evidence);
      acs = acs.map((a, j) => (j === i ? { ...a, evidence } : a));
      links.push(evidence);
    }
    if (ticks.count || linked.length || pages.length) {
      const folder = linked.length ? evidenceFolder(card) : null;
      next = { ...next, acs, extra: folder ? { ...next.extra, [EVIDENCE_KEY]: folder } : next.extra };
      if (ticks.count) {
        changes.push(`ticked ${plural(ticks.count, "criterion", "criteria")}`);
        delta.criteria = wanted.map((c) => c.criterion).filter((_, i) => !card.acs[ticks.at[i] ?? -1]?.done);
      }
      if (linked.length) {
        changes.push(`linked ${plural(linked.length, "evidence file")}`);
        delta.evidence = linked;
      }
      if (pages.length) {
        changes.push(`listed ${plural(pages.length, "page")} to capture`);
        delta.pages = pages;
      }
    }
  }
  if (input.note) {
    const line = `- ${at.slice(0, 10)} (${squash(who)}): ${input.note}`;
    next = { ...next, notes: card.notes.trim() ? `${card.notes.trim()}\n${line}` : line };
    changes.push("added a note");
    delta.note = input.note;
  }
  if (Object.keys(delta).length) {
    next = appendHistory(next, { at, field: "report", from: null, to: JSON.stringify(delta), by });
  }
  return { ok: true, card: next, changes, links };
}
