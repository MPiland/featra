/** STORY-81: front matter, session ids and temp or worktree paths are kept out of what the user reads. */
import { describe, expect, it } from "vitest";
import { shownPath, shownText } from "../src/hidden-detail.ts";

const FRONT = "---\nid: STORY-12\nstatus: In Progress\nhistory:\n  - at: 2026-11-29\n---\n";

describe("shownText: front matter", () => {
  it("takes a card's front matter off the start of a message", () => {
    expect(shownText(`${FRONT}\n## Description\n\nAs a builder`)).toEqual({
      text: "## Description\n\nAs a builder",
      hidden: true,
    });
  });

  it("takes front matter out from the middle of a reply, with its code fence", () => {
    const text = `Here is the card:\n\n\`\`\`yaml\n${FRONT}\`\`\`\n\nDone.`;
    expect(shownText(text)).toEqual({ text: "Here is the card:\n\nDone.", hidden: true });
  });

  it("keeps a markdown rule and the prose between two rules", () => {
    const text = "Intro\n\n---\nThis is prose, not YAML\nMore prose\n---\n\nEnd";
    expect(shownText(text)).toEqual({ text, hidden: false });
  });
});

describe("shownText: session ids", () => {
  it.each([
    ["Started session 3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6 for you.", "Started for you."],
    ["Session id: 3F2A9C1E-1B2C-4D5E-8F90-A1B2C3D4E5F6", ""],
    ["Resumed (3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6).", "Resumed."],
  ])("%s reads %j", (text, shown) => {
    expect(shownText(text)).toEqual({ text: shown, hidden: true });
  });
});

describe("shownText: temp and worktree paths", () => {
  it.each([
    ["Saved to C:\\Users\\me\\AppData\\Local\\Temp\\featra-abc\\shot.png.", "Saved to shot.png."],
    ["Wrote /tmp/featra-1/out.log", "Wrote out.log"],
    ["See /private/var/folders/x/T/run/report.json", "See report.json"],
    [
      "Edited D:\\dev\\app\\.claude\\worktrees\\story-81\\packages\\a.ts, then ran tests",
      "Edited packages/a.ts, then ran tests",
    ],
    ["In `/repo/.featra/worktrees/story-1-draft/src/x.ts`", "In `src/x.ts`"],
  ])("%s reads %s", (text, shown) => {
    expect(shownText(text)).toEqual({ text: shown, hidden: true });
  });

  it("keeps project paths, links and a folder called tmp inside the project", () => {
    for (const text of ["Edited src/tmp/a.ts", "Open https://example.com/tmp/x", "Read packages/client/README.md"]) {
      expect(shownText(text)).toEqual({ text, hidden: false });
    }
  });

  it("names a worktree's own folder in words", () => {
    expect(shownPath("D:/dev/app/.featra/worktrees/story-1")).toBe("the story's folder");
    expect(shownPath("src/a.ts")).toBeNull();
  });
});

describe("shownText: plain text", () => {
  it("leaves text with nothing to take out exactly as it is, indentation and all", () => {
    const text = "Done:\n\n    code  block\n- item";
    expect(shownText(text)).toEqual({ text, hidden: false });
  });
});
