/**
 * STORY-97: the session is told to sweep what it learned into a hand-in, by its role and by its story's first message,
 * and what it is told follows the project's knowledge setting.
 */
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ROLES,
  bugHandInRule,
  HAND_IN_TOOL,
  handInRule,
  leadWithHandIn,
  parseCard,
  roleWithHandIn,
  storyFirstMessage,
  storyHandIn,
  type Role,
} from "../src/index.ts";

const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id) as Role;

const card = parseCard(
  "---\nid: STORY-9\ntype: story\ntitle: Do it\nstatus: New\nparent: FEAT-2\n---\n\n## Acceptance criteria\n\n- [ ] Done.\n",
  "STORY-9-do-it.md",
);
const first = (knowledge: "edit" | "propose" | "read-only") =>
  storyFirstMessage({ card, branch: "b", worktree: "w", brief: "Mind the paths.", knowledge });

describe("the hand-in rule", () => {
  // STORY-99 review spec change: Read only can't move the card, so its rule no longer says "before you move the card to
  // Acceptance" (was: every setting's did); it hands in before the turn ends.
  it("names the tool and comes before Acceptance, or under Read only, which can't move the card, before the turn ends", () => {
    for (const k of ["edit", "propose", "read-only"] as const) expect(handInRule(k)).toContain(HAND_IN_TOOL);
    for (const k of ["edit", "propose"] as const) {
      expect(handInRule(k)).toContain("before you move the card to Acceptance");
    }
    expect(handInRule("read-only")).toContain("before you end your turn");
    expect(handInRule("read-only")).not.toContain("Acceptance");
  });

  // A regression (STORY-97 review): the rule said "Featra writes them" whatever the setting.
  // STORY-99 spec change: Read only proposes too, so its rule says the changes wait in the Inbox (was: no rule).
  it("says what becomes of the changes under each setting, and under Read only that they wait in the Inbox", () => {
    expect(handInRule("edit")).toContain("Featra writes them");
    expect(handInRule("propose")).toContain("they wait for review");
    expect(handInRule("propose")).not.toContain("Featra writes them");
    expect(handInRule("read-only")).toContain("they wait in the Inbox");
    expect(handInRule("read-only")).not.toContain("Featra writes them");
  });

  it("ends the Developer's prompt, and only the Developer's", () => {
    expect(roleWithHandIn(role("developer"), "edit").prompt.endsWith(handInRule("edit") ?? "")).toBe(true);
    expect(roleWithHandIn(role("developer"), "read-only").prompt.endsWith(handInRule("read-only"))).toBe(true);
    expect(roleWithHandIn(role("dev-lead"), "edit")).toEqual(role("dev-lead"));
    expect(role("developer").prompt).not.toContain(HAND_IN_TOOL);
  });
});

// STORY-97 final review: only the Dev Lead may hand in for a bug, so it is the one told to.
describe("the Dev Lead's bug hand-in rule", () => {
  it("names the tool and the bug it closes, and says what becomes of the changes under each setting", () => {
    // STORY-99 review spec change: under Read only the Dev Lead can't close the bug (was: "When you close a bug" for all).
    for (const k of ["edit", "propose", "read-only"] as const) expect(bugHandInRule(k)).toContain(HAND_IN_TOOL);
    for (const k of ["edit", "propose"] as const) expect(bugHandInRule(k)).toContain("When you close a bug");
    expect(bugHandInRule("read-only")).toContain("When a bug's work is done");
    expect(bugHandInRule("read-only")).not.toContain("close");
    expect(bugHandInRule("edit")).toContain("Featra writes them");
    expect(bugHandInRule("propose")).toContain("they wait for review");
    expect(bugHandInRule("read-only")).toContain("they wait in the Inbox");
  });

  it("ends the Dev Lead's prompt, and only the Dev Lead's", () => {
    expect(leadWithHandIn(role("dev-lead"), "edit").prompt.endsWith(bugHandInRule("edit") ?? "")).toBe(true);
    expect(leadWithHandIn(role("dev-lead"), "read-only").prompt.endsWith(bugHandInRule("read-only"))).toBe(true);
    expect(leadWithHandIn(role("developer"), "edit")).toEqual(role("developer"));
    expect(role("dev-lead").prompt).not.toContain(HAND_IN_TOOL);
  });
});

describe("a story's first message", () => {
  it("has the hand-in line before the Dev Lead's brief", () => {
    const text = first("propose");
    const line = storyHandIn("propose") ?? "";
    expect(line).toContain(HAND_IN_TOOL);
    expect(line).toContain("they wait for review");
    expect(text).toContain(line);
    expect(text.indexOf(line)).toBeLessThan(text.indexOf("Brief from the Dev Lead"));
    expect(text.endsWith("Brief from the Dev Lead:\nMind the paths.")).toBe(true);
    expect(first("edit")).toContain("Featra writes them");
  });

  // STORY-99 spec change: Read only proposes, so its story is told to hand in too (was: no hand-in line).
  it("has a hand-in line under Read only, saying the changes wait in the Inbox", () => {
    expect(storyHandIn("read-only")).toContain("they wait in the Inbox");
    expect(first("read-only")).toContain(storyHandIn("read-only"));
    expect(storyHandIn("propose")).toContain("Before you move this card to Acceptance");
    expect(storyHandIn("read-only")).not.toContain("Acceptance");
  });
});
