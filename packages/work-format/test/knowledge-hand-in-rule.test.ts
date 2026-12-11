/** STORY-97: the session is told to sweep what it learned into a hand-in, by its role and by its story's first message. */
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ROLES,
  DEVELOPER_HAND_IN_RULE,
  HAND_IN_TOOL,
  parseCard,
  STORY_HAND_IN,
  storyFirstMessage,
} from "../src/index.ts";

const prompt = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)?.prompt ?? "";

const card = parseCard(
  "---\nid: STORY-9\ntype: story\ntitle: Do it\nstatus: New\nparent: FEAT-2\n---\n\n## Acceptance criteria\n\n- [ ] Done.\n",
  "STORY-9-do-it.md",
);

describe("the hand-in rule", () => {
  it("is in the Developer preset, names the tool and comes before Acceptance", () => {
    expect(prompt("developer")).toContain(DEVELOPER_HAND_IN_RULE);
    expect(DEVELOPER_HAND_IN_RULE).toContain(HAND_IN_TOOL);
    expect(DEVELOPER_HAND_IN_RULE).toContain("before you move the card to Acceptance");
  });

  it("is in a story's first message, before the Dev Lead's brief", () => {
    const text = storyFirstMessage({ card, branch: "b", worktree: "w", brief: "Mind the paths." });
    expect(text).toContain(STORY_HAND_IN);
    expect(STORY_HAND_IN).toContain(HAND_IN_TOOL);
    expect(text.indexOf(STORY_HAND_IN)).toBeLessThan(text.indexOf("Brief from the Dev Lead"));
    expect(text.endsWith("Brief from the Dev Lead:\nMind the paths.")).toBe(true);
  });
});
