// The fake card server's UAT run (STORY-94): each Pass or Fail saved on the feature's card with work-format's rules.
// card-server.ts puts the merge as the server last read it on the Work list and the card. A run over with failures, or
// stopped at one, has them sent to the Dev Lead; and feedback is kept on the card (STORY-95).
import {
  atUat,
  feedbackRefusal,
  resultRefusal,
  runFailed,
  scenariosOf,
  sendRefusal,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  withFeedback,
  withSent,
  withUatResult,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import type { UatAnswer, UatBridge } from "../src/uat.ts";

export interface UatFakeContext {
  cardsIn: (dir: string) => Card[];
  changed: (dir: string, card: Card) => void;
  calls: string[];
  at: string;
  configOf: (dir: string) => ProjectConfig;
  /** What the server answers instead, when a test sets it. */
  answer?: UatBridge["uatResult"];
  /** What the Dev Lead's chat does with what the run sends it, now. Default: it takes it, and the card records it. */
  lead?: () => UatLead | undefined;
}

/** The Dev Lead's chat refuses what the run sends it, with why; or takes it while the card doesn't record it. */
export interface UatLead {
  refuses?: string;
  unrecorded?: boolean;
}

type Fail = { ok: false; error: string };

/**
 * Saving a result is the server's to prove (uat-result.test.ts, uat-back.test.ts: the lane, the branch's card, the
 * Dev Lead's chat): the fake applies work-format's rules, the Accept on the last Pass too, and the failures sent once
 * the run is over or stopped, and pushes the card, unless the test sets the answer. A send the Dev Lead's chat refuses
 * leaves the result saved, and says why (`unsent`).
 */
export function uatFake({ cardsIn, changed, calls, at, configOf, answer, lead }: UatFakeContext): UatBridge {
  const waiting = (dir: string, id: string): Card | Fail => {
    const cards = cardsIn(dir);
    const card = cards.find((c) => c.id === id);
    if (!card || !atUat(card, cards, configOf(dir))) return { ok: false, error: UAT_MESSAGES.notWaiting(id) };
    return card;
  };
  /** Sends `card`'s failures: refused with why, or taken and, unless the card doesn't record it, recorded. */
  const send = (dir: string, card: Card): UatAnswer => {
    const chat = lead?.() ?? {};
    if (chat.refuses) return { ok: false, error: chat.refuses };
    if (chat.unrecorded) return { ok: true, unrecorded: true };
    changed(dir, withSent(card, at));
    return { ok: true };
  };
  return {
    uatResult: async (dir, id, scenario, title, result, more = {}): Promise<UatAnswer> => {
      const shots = more.annotations?.map((a) => `#${a.number}:${a.comment}:${a.screenshot ?? "none"}`).join(",");
      const extra = `${more.note ? `:${more.note}` : ""}${more.stop ? ":stop" : ""}${shots ? `:${shots}` : ""}`;
      calls.push(`uatResult:${dir}:${id}:${scenario}:${result}${extra}`);
      if (answer) return answer(dir, id, scenario, title, result, more);
      const card = waiting(dir, id);
      if (!("id" in card)) return card;
      if (more.stop && result !== "failed") return { ok: false, error: UAT_BACK_MESSAGES.stopOnFail };
      const why = resultRefusal(card);
      if (why) return { ok: false, error: why };
      const numbers = (more.annotations ?? []).map((a) => a.number);
      const next = withUatResult(card, scenario, title, result, at, more.note, numbers);
      if (!next) return { ok: false, error: UAT_MESSAGES.changed };
      changed(dir, next);
      if (!runFailed(scenariosOf(next)) && !more.stop) return { ok: true };
      const r = send(dir, next);
      return r.ok ? r : { ok: true, unsent: r.error };
    },
    uatSend: async (dir, id): Promise<UatAnswer> => {
      calls.push(`uatSend:${dir}:${id}`);
      const card = waiting(dir, id);
      if (!("id" in card)) return card;
      const refused = sendRefusal(card, false);
      return refused ? { ok: false, error: refused } : send(dir, card);
    },
    uatFeedback: async (dir, id, text, annotations = []): Promise<UatAnswer> => {
      const shots = annotations.map((a) => `:#${a.number}:${a.comment}:${a.screenshot ?? "none"}`).join("");
      calls.push(`uatFeedback:${dir}:${id}:${text}${shots}`);
      const refused = feedbackRefusal(text) ?? lead?.()?.refuses;
      if (refused) return { ok: false, error: refused };
      const card = waiting(dir, id);
      if (!("id" in card)) return card;
      if (lead?.()?.unrecorded) return { ok: true, unrecorded: true };
      changed(dir, withFeedback(card, text).card);
      return { ok: true };
    },
  };
}
