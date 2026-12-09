/**
 * STORY-96: the annotations made in the preview during a UAT run, as the feature's card and the run's calls keep them.
 * A Fail records the numbers of the annotations that went with it on the scenario, the failures message names them, and
 * a follow-up run starts without them. Run for real on cards built with work-format's own constructors.
 */
import { describe, expect, it } from "vitest";
import {
  buildWorkList,
  failuresMessage,
  MAIN,
  normalizeWorkList,
  highestAnnotation,
  parseCard,
  scenariosOf,
  serializeCard,
  uatFeedbackParams,
  uatResultParams,
  withFailureRouted,
  withFollowUp,
  withSent,
  withUatResult,
  withUatStarted,
  type Card,
} from "../src/index.ts";
import { readAnnotationPage, type SentAnnotation } from "../src/annotation-page.ts";
import { at } from "./fixtures.ts";
import { A, B, C, must, on, ready } from "./uat-back-fixtures.ts";

/** A page as an annotation sent with a call carries it, read as the call reads it. */
const page = readAnnotationPage({
  kind: "region",
  url: "http://127.0.0.1:5173/",
  viewport: { width: 800, height: 600 },
});
const sent = (number: number): SentAnnotation => ({ number, comment: `Note ${number}`, screenshot: null, page });
const fail = (card: Card, i: number, numbers: number[], note = "Wrong") =>
  must(withUatResult(card, i, scenariosOf(card)[i]!.title, "failed", at(10 + i), note, numbers) ?? "refused");
const reread = (card: Card) => scenariosOf(parseCard(serializeCard(card)));

describe("a scenario's annotations on the card", () => {
  it("records a Fail's annotation numbers, and reads them back from the card", () => {
    const card = fail(ready(), 0, [2, 1]);
    expect(reread(card)[0]).toEqual({ ...A, result: "failed", note: "Wrong", annotations: [1, 2] });
    expect(serializeCard(card)).toContain("Annotations: 1, 2");
  });

  it("adds a second Fail's numbers to those the scenario had, each once", () => {
    const card = fail(fail(ready(), 0, [1, 2]), 0, [2, 3]);
    expect(reread(card)[0]?.annotations).toEqual([1, 2, 3]);
  });

  it("drops them when the scenario passes after all", () => {
    const failed = fail(ready(), 0, [1]);
    const passed = must(withUatResult(failed, 0, A.title, "passed", at(20)) ?? "refused");
    expect(reread(passed)[0]).toEqual({ ...A, result: "passed" });
  });

  it("keeps no line for a Fail without annotations", () => {
    const card = fail(ready(), 0, []);
    expect(reread(card)[0]).not.toHaveProperty("annotations");
    expect(serializeCard(card)).not.toContain("Annotations:");
  });

  it("reads past numbers that aren't whole and positive", () => {
    const card = fail(ready(), 0, [1]);
    const text = serializeCard(card).replace("Annotations: 1", "Annotations: 3, x, 0, -2, 1.5, 3, 1");
    expect(scenariosOf(parseCard(text))[0]?.annotations).toEqual([1, 3]);
  });

  it("numbers on past the highest of the run going on, and a follow-up run starts again", () => {
    const card = fail(fail(ready(), 0, [1, 2]), 1, [3]);
    expect(highestAnnotation(scenariosOf(card))).toBe(3);
    expect(highestAnnotation(scenariosOf(ready()))).toBe(0);
    const passed = must(withUatResult(card, 2, C.title, "passed", at(30)) ?? "refused");
    const routed = [A, B].reduce((c, s) => must(withFailureRouted(c, s.title, "STORY-1")), withSent(passed, at(31)));
    const next = must(withFollowUp(withUatStarted(routed, at(32)), [], "session:tester", at(33)));
    expect(scenariosOf(next).filter((s) => s.annotations)).toEqual([]);
    expect(highestAnnotation(scenariosOf(next))).toBe(0);
  });

  it("names each failure's annotations in the message to the Dev Lead", () => {
    const card = fail(fail(ready(), 0, [1]), 1, [2, 3], "Still signed in");
    const message = failuresMessage(card, true);
    expect(message).toContain('- "Sign in" (from STORY-1): Wrong (annotation 1)');
    expect(message).toContain('- "Sign out" (from STORY-1): Still signed in (annotations 2, 3)');
  });
});

describe("the run's calls with annotations", () => {
  const base = { dir: "/p", id: "FEAT-1", scenario: 0, title: "Sign in" };

  it("takes a Fail's annotations", () => {
    expect(uatResultParams({ ...base, result: "failed", annotations: [sent(1)] })?.annotations).toEqual([sent(1)]);
    expect(uatResultParams({ ...base, result: "failed", annotations: [] })).not.toHaveProperty("annotations");
  });

  it("refuses annotations with a Pass, and malformed ones", () => {
    expect(uatResultParams({ ...base, result: "passed", annotations: [sent(1)] })).toBeNull();
    expect(uatResultParams({ ...base, result: "failed", annotations: [{ number: "1" }] })).toBeNull();
    expect(uatResultParams({ ...base, result: "failed", annotations: "1" })).toBeNull();
  });

  it("takes feedback's annotations, and refuses malformed ones", () => {
    const params = { dir: "/p", id: "FEAT-1", text: "Bigger" };
    expect(uatFeedbackParams({ ...params, annotations: [sent(1)] })).toEqual({ ...params, annotations: [sent(1)] });
    expect(uatFeedbackParams(params)).toEqual(params);
    expect(uatFeedbackParams({ ...params, annotations: [{}] })).toBeNull();
  });
});

/** The Work list of one feature at UAT, through the wire, in a project whose dev server is `devServerCommand`. */
const listOf = (devServerCommand: string | null) => {
  const card = ready();
  const owned = { card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` };
  const built = buildWorkList({ cards: [owned], stale: [], problems: [] }, { ...on, devServerCommand });
  return normalizeWorkList(JSON.parse(JSON.stringify(built)));
};

describe("the project's preview", () => {
  it("is on the Work list when the project has a dev server Featra can start", () => {
    expect(listOf("pnpm dev").preview).toBe(true);
  });

  it("isn't for a project without one: its run keeps the checklist", () => {
    expect(listOf(null)).not.toHaveProperty("preview");
  });
});
