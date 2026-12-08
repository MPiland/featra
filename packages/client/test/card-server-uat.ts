// The fake card server's UAT run (STORY-94): each Pass or Fail saved on the feature's card with work-format's rules.
// card-server.ts puts the merge as the server last read it on the Work list and the card.
import { atUat, UAT_MESSAGES, withUatResult, type Card, type ProjectConfig } from "@featra/work-format";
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
 * Saving a result is the server's to prove (uat-result.test.ts: the lane, the branch's card): the fake applies
 * work-format's rules, the Accept on the last Pass too, and pushes the card, unless the test sets the answer.
 */
export function uatFake({ cardsIn, changed, calls, at, configOf, answer }: UatFakeContext): UatBridge {
  return {
    uatResult: async (dir, id, scenario, title, result): Promise<ReviewResult> => {
      calls.push(`uatResult:${dir}:${id}:${scenario}:${result}`);
      if (answer) return answer(dir, id, scenario, title, result);
      const cards = cardsIn(dir);
      const card = cards.find((c) => c.id === id);
      if (!card || !atUat(card, cards, configOf(dir))) return { ok: false, error: UAT_MESSAGES.notWaiting(id) };
      const next = withUatResult(card, scenario, title, result, at);
      if (!next) return { ok: false, error: UAT_MESSAGES.changed };
      changed(dir, next);
      return { ok: true };
    },
  };
}
