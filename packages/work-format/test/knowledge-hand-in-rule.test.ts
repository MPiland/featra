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
  it("names the tool and comes before Acceptance", () => {
    for (const k of ["edit", "propose"] as const) {
      expect(handInRule(k)).toContain(HAND_IN_TOOL);
      expect(handInRule(k)).toContain("before you move the card to Acceptance");
    }
  });

  // A regression (STORY-97 review): the rule said "Featra writes them" whatever the setting.
  it("says what becomes of the changes under each setting, and is none under Read only", () => {
    expect(handInRule("edit")).toContain("Featra writes them");
    expect(handInRule("propose")).toContain("they wait for review");
    expect(handInRule("propose")).not.toContain("Featra writes them");
    expect(handInRule("read-only")).toBeNull();
  });

  it("ends the Developer's prompt, and only the Developer's", () => {
    expect(roleWithHandIn(role("developer"), "edit").prompt.endsWith(handInRule("edit") ?? "")).toBe(true);
    expect(roleWithHandIn(role("developer"), "read-only")).toEqual(role("developer"));
    expect(roleWithHandIn(role("dev-lead"), "edit")).toEqual(role("dev-lead"));
    expect(role("developer").prompt).not.toContain(HAND_IN_TOOL);
  });
});

// STORY-97 final review: only the Dev Lead may hand in for a bug, so it is the one told to.
describe("the Dev Lead's bug hand-in rule", () => {
  it("names the tool and the bug it closes, and says what becomes of the changes; none under Read only", () => {
    for (const k of ["edit", "propose"] as const) {
      expect(bugHandInRule(k)).toContain(HAND_IN_TOOL);
      expect(bugHandInRule(k)).toContain("When you close a bug");
    }
    expect(bugHandInRule("edit")).toContain("Featra writes them");
    expect(bugHandInRule("propose")).toContain("they wait for review");
    expect(bugHandInRule("read-only")).toBeNull();
  });

  it("ends the Dev Lead's prompt, and only the Dev Lead's", () => {
    expect(leadWithHandIn(role("dev-lead"), "edit").prompt.endsWith(bugHandInRule("edit") ?? "")).toBe(true);
    expect(leadWithHandIn(role("dev-lead"), "read-only")).toEqual(role("dev-lead"));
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

  it("has no hand-in line under Read only", () => {
    expect(storyHandIn("read-only")).toBeNull();
    expect(first("read-only")).not.toContain(HAND_IN_TOOL);
  });
});
