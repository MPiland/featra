/** STORY-81 AC3: what a merge leaves to do is said in the product's words, never as a git command. */
import { describe, expect, it } from "vitest";
import { MERGE_NOTES } from "../src/feature-merge-notes.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";

describe("AC3: merge notes use the product's words", () => {
  it("says what to do without push, pull or check out", () => {
    const notes = [
      SETTLE_NOTES.feature("feature/1"),
      SETTLE_NOTES.apart("main"),
      SETTLE_NOTES.ahead("main", 1),
      SETTLE_NOTES.ahead("main", 3),
      MERGE_NOTES.checkedOut("feature/1", "main"),
      MERGE_NOTES.openIn("feature/1", "C:\\work\\one"),
    ];
    for (const note of notes) expect(note).not.toMatch(/\b(push|pull|check(ed)? out|checkout)\b/i);
    expect(SETTLE_NOTES.ahead("main", 1)).toBe("main has one commit GitHub doesn't have yet; send it to GitHub.");
    expect(MERGE_NOTES.checkedOut("feature/1", "main")).toBe(
      "feature/1 is still open in the project, so its cards stay there. Switch the project to main.",
    );
  });
});
