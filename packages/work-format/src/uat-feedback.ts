/**
 * Feedback during a UAT run (STORY-95, ADR 0064): what the user wants changed that isn't a failure. It is kept in the
 * feature's card, in a `## UAT feedback` section, numbered in the order it was left, and sent to the feature's Dev
 * Lead, who makes it a draft card or a roadmap entry and says which through the Featra MCP's `route_feedback`. It never
 * holds the feature back: whether the feature waits at UAT or merges doesn't read it.
 */
import { readSentAnnotations, type SentAnnotation } from "./annotation-page.ts";
import { cardParams } from "./card-view-types.ts";
import { parseId } from "./ids.ts";
import type { Card } from "./types.ts";
import { ROADMAP, type UatFeedback } from "./uat-types.ts";
import { isRecord } from "./utils/guards.ts";

export const FEEDBACK_HEADING = "UAT feedback";
/** The Featra MCP tool the Dev Lead says where a piece of feedback went with. */
export const ROUTE_FEEDBACK_TOOL = "route_feedback";
/** The longest piece of feedback, or failure note, in characters. */
export const FEEDBACK_MAX = 2000;

export const FEEDBACK_MESSAGES = {
  empty: "Say what you'd change.",
  tooLong: `Keep it under ${FEEDBACK_MAX.toLocaleString("en-US")} characters.`,
  noFeedback: "Sending feedback isn't available here.",
  badInput:
    "Give the feature's id as `feature`, the feedback's number as `feedback`, and `to` as `draft` with the draft " +
    "card's id as `card`, or as `roadmap`.",
  noSuch: (id: string, n: number) => `${id} has no feedback ${n}.`,
  already: (n: number) => `Feedback ${n} already went somewhere.`,
  notDraft: (card: string) => `${card} isn't a draft card.`,
  routed: (n: number, to: string) =>
    `Feedback ${n} is recorded as ${to === ROADMAP ? "a roadmap entry" : `drafted as ${to}`}. The user sees it in the run.`,
} as const;

/** One line: whitespace runs, line breaks too, become one space. */
const oneLine = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Why `text` can't be sent as feedback or a failure's note, or null when it can. */
export function feedbackRefusal(text: string): string | null {
  const t = oneLine(text);
  if (!t) return FEEDBACK_MESSAGES.empty;
  return t.length > FEEDBACK_MAX ? FEEDBACK_MESSAGES.tooLong : null;
}

/** Why a Fail's `note` is refused, or null: none is fine (an agent, an older client), but a long one isn't kept. */
export const noteRefusal = (note: string | undefined): string | null =>
  oneLine(note).length > FEEDBACK_MAX ? FEEDBACK_MESSAGES.tooLong : null;

const WENT = "Went to: ";

/** The feedback as its card section holds it: a numbered list, each with where it went once the Dev Lead says. */
export const formatFeedback = (feedback: readonly UatFeedback[]): string =>
  feedback
    .map((f, i) => [`${i + 1}. ${oneLine(f.text)}`, ...(f.to ? [`   ${WENT}${f.to}`] : [])].join("\n"))
    .join("\n");

/** The feedback in a `## UAT feedback` section's text. */
export function parseFeedback(text: string): UatFeedback[] {
  const feedback: UatFeedback[] = [];
  for (const line of text.split("\n")) {
    const entry = /^\d+\.\s+(.+)$/.exec(line);
    const went = line.trim().startsWith(WENT) ? line.trim().slice(WENT.length).trim() : "";
    const last = feedback.at(-1);
    if (entry?.[1]) feedback.push({ text: entry[1].trim() });
    else if (went && last) last.to = went;
  }
  return feedback;
}

/** The feedback left on the feature, in order. */
export const feedbackOf = (card: Pick<Card, "extraSections">): UatFeedback[] =>
  parseFeedback(card.extraSections.find((s) => s.heading === FEEDBACK_HEADING)?.content ?? "");

function withFeedbackSection(card: Card, feedback: readonly UatFeedback[]): Card {
  const kept = card.extraSections.filter((s) => s.heading !== FEEDBACK_HEADING);
  return { ...card, extraSections: [...kept, { heading: FEEDBACK_HEADING, content: formatFeedback(feedback) }] };
}

/** The feature with `text` left as its next piece of feedback, and that piece's number. */
export function withFeedback(card: Card, text: string): { card: Card; n: number } {
  const feedback = [...feedbackOf(card), { text: oneLine(text) }];
  return { card: withFeedbackSection(card, feedback), n: feedback.length };
}

/** The feature with feedback `n` (from 1) recorded as gone `to`, or why not. */
export function withFeedbackRouted(card: Card, n: number, to: string): Card | string {
  const feedback = feedbackOf(card);
  const at = feedback[n - 1];
  if (!at) return FEEDBACK_MESSAGES.noSuch(card.id, n);
  if (at.to) return FEEDBACK_MESSAGES.already(n);
  return withFeedbackSection(card, feedback.with(n - 1, { ...at, to }));
}

/** What the feature's Dev Lead is sent with feedback `n`. */
export const feedbackMessage = (feature: string, n: number, text: string): string =>
  [
    `UAT feedback on ${feature} (#${n}): ${oneLine(text)}`,
    "It isn't a failure and doesn't hold the feature back. Make it a draft card with draft_cards, or a roadmap entry " +
      `in ROADMAP.md, then say which with ${ROUTE_FEEDBACK_TOOL}, giving \`feature\` as ${feature} and \`feedback\` as ${n}.`,
  ].join("\n\n");

/** A `route_feedback` call: the feature, which feedback, and where it went: a draft card's id, or `roadmap`. */
export interface RouteFeedbackInput {
  feature: string;
  feedback: number;
  to: string;
}

/** A `route_feedback` call's input, or what to fix. */
export function parseRouteFeedback(
  input: unknown,
): { ok: true; value: RouteFeedbackInput } | { ok: false; error: string } {
  const raw = isRecord(input) ? input : {};
  const feature = oneLine(raw.feature).toUpperCase();
  const n = raw.feedback;
  const card = oneLine(raw.card).toUpperCase();
  // A parsed input (`to` the card's id) parses to itself: the MCP checks a call, and the server checks it again.
  const given = raw.to === "draft" ? card : oneLine(raw.to).toUpperCase();
  const to = raw.to === ROADMAP ? ROADMAP : parseId(given) ? given : null;
  if (parseId(feature)?.prefix !== "FEAT" || typeof n !== "number" || !Number.isInteger(n) || n < 1 || !to) {
    return { ok: false, error: FEEDBACK_MESSAGES.badInput };
  }
  return { ok: true, value: { feature, feedback: n, to } };
}

/** A `feature.uatFeedback` call: the feature, the text, and the annotations made in the preview with it (STORY-96). */
export interface UatFeedbackParams {
  dir: string;
  id: string;
  text: string;
  annotations?: SentAnnotation[];
}

/** The `{ dir, id, text, annotations? }` params of `feature.uatFeedback`, or null. */
export function uatFeedbackParams(params: unknown): UatFeedbackParams | null {
  const p = cardParams(params);
  if (!p || !isRecord(params) || typeof params.text !== "string") return null;
  const annotations = params.annotations === undefined ? [] : readSentAnnotations(params.annotations);
  if (!annotations) return null;
  return { ...p, text: params.text, ...(annotations.length ? { annotations } : {}) };
}
