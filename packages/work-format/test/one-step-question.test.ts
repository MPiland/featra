/**
 * STORY-86: which questions the chat list's card answers in one step, and the answers one choice or the user's own
 * words make. The same `answersOf` the chat's card uses, so both answer alike.
 */
import { describe, expect, it } from "vitest";
import { answersOf, EMPTY_DRAFT, oneStepAnswers, oneStepQuestion, type Question } from "../src/questions.ts";

const COLOUR: Question = {
  question: "Which colour?",
  header: "Colour",
  options: [
    { label: "Blue", description: "Calm" },
    { label: "Red", description: "" },
  ],
  multiSelect: false,
};
const FEATURES: Question = { ...COLOUR, question: "Which features?", multiSelect: true };

describe("AC4: oneStepQuestion — what the card can answer with one choice", () => {
  it("is the question when there is one, a choice of one", () => {
    expect(oneStepQuestion([COLOUR])).toBe(COLOUR);
  });

  it("is null for several questions, even of one choice each", () => {
    expect(oneStepQuestion([COLOUR, { ...COLOUR, question: "Which size?" }])).toBeNull();
  });

  it("is null for a choice of several", () => {
    expect(oneStepQuestion([FEATURES])).toBeNull();
  });

  it("is null for no questions", () => {
    expect(oneStepQuestion([])).toBeNull();
  });
});

describe("AC2, AC3: oneStepAnswers — the answer one option or the user's own words make", () => {
  it("answers with the option chosen, keyed by the question, as the chat's card does", () => {
    const draft = { ...EMPTY_DRAFT, picked: ["Red"] };
    expect(oneStepAnswers(COLOUR, draft)).toEqual({ "Which colour?": ["Red"] });
    expect(oneStepAnswers(COLOUR, draft)).toEqual(answersOf([COLOUR], [draft]));
  });

  it("answers with the user's own words, trimmed", () => {
    expect(oneStepAnswers(COLOUR, { ...EMPTY_DRAFT, other: "  Green " })).toEqual({ "Which colour?": ["Green"] });
  });

  it("is null for a blank reply: nothing is sent", () => {
    expect(oneStepAnswers(COLOUR, { ...EMPTY_DRAFT, other: "   " })).toBeNull();
  });

  it("takes only an option's label for a question that takes only its options", () => {
    const only = { ...COLOUR, optionsOnly: true };
    expect(oneStepAnswers(only, { ...EMPTY_DRAFT, other: "Green" })).toBeNull();
    expect(oneStepAnswers(only, { ...EMPTY_DRAFT, picked: ["Blue"] })).toEqual({ "Which colour?": ["Blue"] });
  });
});
