import { describe, expect, it } from "vitest";
import { AC_PROOFS, AC_STANDINGS, evidenceLadder } from "../src/evidence-ladder.ts";
import { PR_CHECKS, PR_STATES } from "../src/prs-types.ts";
import {
  prChecksTone,
  prStateTone,
  proofTone,
  standingTone,
  STATUS_TONES,
  stepTone,
  TONE_COLOURS,
  TONE_MEANINGS,
} from "../src/status-tones.ts";
import { TONES } from "../src/work-list-types.ts";

describe("the tone map", () => {
  it("gives every tone, a stage's included, one colour token and one meaning", () => {
    expect(Object.keys(TONE_COLOURS).toSorted()).toEqual([...STATUS_TONES].toSorted());
    expect(Object.keys(TONE_MEANINGS).toSorted()).toEqual([...STATUS_TONES].toSorted());
    for (const tone of TONES) expect(STATUS_TONES).toContain(tone);
  });

  it("has no duplicates: no colour token stands for two tones", () => {
    const tokens = Object.values(TONE_COLOURS);
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it("doesn't draw active work in the warning colour", () => {
    expect(TONE_COLOURS.active).not.toBe(TONE_COLOURS.attention);
    expect(TONE_COLOURS.active).not.toBe("--warn");
  });
});

describe("what each status reads as", () => {
  it.each([
    ["open", "active"],
    ["draft", "idle"],
    ["merged", "done"],
    ["closed", "cancelled"],
  ] as const)("a PR %s is %s", (state, tone) => {
    expect(prStateTone(state)).toBe(tone);
  });

  it("a merged PR isn't drawn in the review colour", () => {
    expect(prStateTone("merged")).not.toBe("review");
  });

  it.each([
    ["passing", "done"],
    ["failing", "failed"],
    ["pending", "active"],
    ["none", "idle"],
  ] as const)("PR checks %s are %s", (checks, tone) => {
    expect(prChecksTone(checks)).toBe(tone);
  });

  it.each([
    ["passed", "done"],
    ["failed", "failed"],
    ["missing", "attention"],
    ["linked", "idle"],
    ["none", "idle"],
  ] as const)("a proof %s is %s", (proof, tone) => {
    expect(proofTone(proof)).toBe(tone);
  });

  it.each([
    ["proven", "done"],
    ["reported", "attention"],
    ["open", "idle"],
  ] as const)("a criterion %s is %s", (standing, tone) => {
    expect(standingTone(standing)).toBe(tone);
  });

  it("maps every value it can be given to a tone of the map", () => {
    const all = [
      ...PR_STATES.map(prStateTone),
      ...PR_CHECKS.map(prChecksTone),
      ...AC_PROOFS.map(proofTone),
      ...AC_STANDINGS.map(standingTone),
    ];
    for (const tone of all) expect(STATUS_TONES).toContain(tone);
  });

  it("draws Reported alone as a claim, and as done once a step past it is held", () => {
    const marks = { reported: true, verified: false, proven: false, accepted: false };
    expect(stepTone(evidenceLadder(marks, []), "reported")).toBe("attention");
    expect(stepTone(evidenceLadder(marks, []), "verified")).toBe("idle");
    const verified = evidenceLadder({ ...marks, verified: true }, []);
    expect(stepTone(verified, "reported")).toBe("done");
    expect(stepTone(verified, "verified")).toBe("done");
  });
});
