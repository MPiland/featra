// The fake card server's UAT run (STORY-94): each Pass or Fail saved on the feature's card with work-format's rules.
// card-server.ts puts the merge as the server last read it on the Work list and the card. A run over with failures, or
// stopped at one, has them sent to the Dev Lead; and feedback is kept on the card (STORY-95).
import {
  atUat,
  feedbackRefusal,
  runFailed,
  scenariosOf,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  uatStatusOf,
  withFeedback,
  withSent,
  withUatResult,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import type { ReviewResult } from "../src/card-pane.ts";
import type { UatBridge } from "../src/uat.ts";

export interface UatFakeContext {
  cardsIn: (dir: string) => Card[];
  changed: (dir: string, card: Card) => void;
  calls: string[];
  at: string;
  configOf: (dir: string) => ProjectConfig;
  /** What the server answers instead, when a test sets it. */
  answer?: UatBridge["uatResult"];
}

/**
 * Saving a result is the server's to prove (uat-result.test.ts, uat-back.test.ts: the lane, the branch's card, the
 * Dev Lead's chat): the fake applies work-format's rules, the Accept on the last Pass too, and the failures sent once
 * the run is over or stopped, and pushes the card, unless the test sets the answer.
 */
export function uatFake({ cardsIn, changed, calls, at, configOf, answer }: UatFakeContext): UatBridge {
  const waiting = (dir: string, id: string): Card | ReviewResult => {
    const cards = cardsIn(dir);
    const card = cards.find((c) => c.id === id);
    if (!card || !atUat(card, cards, configOf(dir))) return { ok: false, error: UAT_MESSAGES.notWaiting(id) };
    return card;
  };
  const sent = (dir: string, card: Card): ReviewResult => {
    changed(dir, withSent(card, at));
    return { ok: true };
  };
  return {
    uatResult: async (dir, id, scenario, title, result, more = {}): Promise<ReviewResult> => {
      const extra = `${more.note ? `:${more.note}` : ""}${more.stop ? ":stop" : ""}`;
      calls.push(`uatResult:${dir}:${id}:${scenario}:${result}${extra}`);
      if (answer) return answer(dir, id, scenario, title, result, more);
      const card = waiting(dir, id);
      if (!("id" in card)) return card;
      if (more.stop && result !== "failed") return { ok: false, error: UAT_BACK_MESSAGES.stopOnFail };
      if (uatStatusOf(card) === "sent") return { ok: false, error: UAT_BACK_MESSAGES.sentAlready(id) };
      const next = withUatResult(card, scenario, title, result, at, more.note);
      if (!next) return { ok: false, error: UAT_MESSAGES.changed };
      if (runFailed(scenariosOf(next)) || more.stop) return sent(dir, next);
      changed(dir, next);
      return { ok: true };
    },
    uatSend: async (dir, id): Promise<ReviewResult> => {
      calls.push(`uatSend:${dir}:${id}`);
      const card = waiting(dir, id);
      return "id" in card ? sent(dir, card) : card;
    },
    uatFeedback: async (dir, id, text): Promise<ReviewResult> => {
      calls.push(`uatFeedback:${dir}:${id}:${text}`);
      const refused = feedbackRefusal(text);
      if (refused) return { ok: false, error: refused };
      const card = waiting(dir, id);
      if (!("id" in card)) return card;
      changed(dir, withFeedback(card, text).card);
      return { ok: true };
    },
  };
}
