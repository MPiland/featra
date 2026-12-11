/** STORY-77 AC5: the chat knows a story's opening brief by the line Featra starts it with. */
import { describe, expect, it } from "vitest";
import { storyFirstMessage } from "../src/index.ts";
import { storyBrief } from "../src/story-brief.ts";
import { story } from "./fixtures.ts";

const card = {
  ...story("STORY-9", "FEAT-5", { status: "In Progress" }),
  title: 'Say "hi" first',
  description: "Do it.",
};
const first = storyFirstMessage({
  card,
  branch: "featra/story-9",
  worktree: "/w/STORY-9",
  brief: "Mind the paths.",
  knowledge: "propose",
});

describe("a story's opening brief", () => {
  it("is known by its first line, and names the story and its title", () => {
    expect(storyBrief(first)).toEqual({ id: "STORY-9", title: 'Say "hi" first' });
  });

  it("isn't any other message, one that quotes the brief later on included", () => {
    expect(storyBrief("hello")).toBeNull();
    expect(storyBrief(`See this:\n${first}`)).toBeNull();
    expect(storyBrief("You are working on STORY-9, and more.")).toBeNull();
  });
});
