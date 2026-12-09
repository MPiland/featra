/**
 * STORY-95 review fixes, as rules: a reopened story leaves its merged PR behind, the run takes clicks only while it is
 * ready, the failures go again only while some aren't put anywhere and the Dev Lead isn't on them, and a Fail's note
 * is capped as feedback is.
 */
import { describe, expect, it } from "vitest";
import {
  failuresMessage,
  FEEDBACK_MAX,
  FEEDBACK_MESSAGES,
  noteRefusal,
  parseCard,
  reopenedStory,
  resultRefusal,
  scenariosOf,
  sendRefusal,
  serializeCard,
  UAT_BACK_MESSAGES,
  withFailureRouted,
  withSent,
  withUatStarted,
} from "../src/index.ts";
import { at, config } from "./fixtures.ts";
import { done, ID, must, ready, run, sent } from "./uat-back-fixtures.ts";

describe("a reopened story (review fix)", () => {
  it("drops a finished story's merged PR and branch, so the fixes get a PR of their own (regression)", () => {
    const merged = { ...done("STORY-1"), pr: "https://github.com/o/r/pull/7", branch: "featra/story-1" };
    const reopened = reopenedStory(merged, scenariosOf(sent())[0]!, config, "session:lead", at(21));
    expect(reopened).toMatchObject({ pr: null, branch: null });
    expect(reopened.history).toContainEqual(
      expect.objectContaining({ field: "pr", from: "https://github.com/o/r/pull/7", to: null, by: "session:lead" }),
    );
    const read = parseCard(serializeCard(reopened));
    expect(read).toMatchObject({ pr: null, branch: null });
  });
});

describe("the run takes a Pass or Fail only while it is ready (review fix)", () => {
  it("refuses one while the failures went, and while the Tester picks the follow-up run (regression)", () => {
    expect(resultRefusal(ready())).toBeNull();
    expect(resultRefusal(sent())).toBe(UAT_BACK_MESSAGES.sentAlready(ID));
    const picking = withUatStarted(must(withFailureRouted(sent(), "Sign in", "STORY-1")), at(30));
    expect(resultRefusal(picking)).toBe(UAT_BACK_MESSAGES.notReady(ID));
  });
});

const over = () => run(ready(), [0, "failed", "No home page"], [1, "failed", "Still signed in"], [2, "passed"]);

describe("sending the failures (review fix)", () => {
  it("goes once the run has failures, and not before or while the Tester picks the follow-up run", () => {
    expect(sendRefusal(over(), false)).toBeNull();
    expect(sendRefusal(run(ready(), [0, "passed"]), false)).toBe(UAT_BACK_MESSAGES.nothingToSend(ID));
    const picking = withUatStarted(must(withFailureRouted(sent(), "Sign in", "STORY-1")), at(30));
    expect(sendRefusal(picking, false)).toBe(UAT_BACK_MESSAGES.notReady(ID));
  });

  it("goes again once they went only while some aren't put anywhere and the Dev Lead isn't on them", () => {
    const gone = withSent(over(), at(20));
    expect(sendRefusal(gone, true)).toBe(UAT_BACK_MESSAGES.sentAlready(ID));
    expect(sendRefusal(gone, false)).toBeNull();
    const one = must(withFailureRouted(gone, "Sign in", "STORY-1"));
    expect(sendRefusal(one, false)).toBeNull();
    const both = must(withFailureRouted(one, "Sign out", "BUG-2"));
    expect(sendRefusal(both, false)).toBe(UAT_BACK_MESSAGES.sentAlready(ID));
  });

  it("quotes only the failures not put anywhere yet", () => {
    const one = must(withFailureRouted(withSent(over(), at(20)), "Sign in", "STORY-1"));
    const message = failuresMessage(one, false);
    expect(message).toContain('- "Sign out" (from STORY-1): Still signed in');
    expect(message).not.toContain('"Sign in"');
  });
});

describe("a Fail's note (review fix)", () => {
  it("is refused when longer than feedback may be; none, or a short one, is fine", () => {
    expect(noteRefusal(undefined)).toBeNull();
    expect(noteRefusal("No home page")).toBeNull();
    expect(noteRefusal("x".repeat(FEEDBACK_MAX))).toBeNull();
    expect(noteRefusal("x".repeat(FEEDBACK_MAX + 1))).toBe(FEEDBACK_MESSAGES.tooLong);
  });
});
