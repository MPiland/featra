/** BUG-99: what counts as the same card, written differently, and what as another one. */
import { describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { sameCard } from "../src/same-card.ts";
import { card } from "./card-repo.ts";

const text = serializeCard(card("STORY-1", "story", "FEAT-1", "New", { description: "As a user, I write." }));

describe("sameCard", () => {
  it.each([
    ["the same text", (t: string) => t],
    ["Windows line endings", (t: string) => t.replaceAll("\n", "\r\n")],
    ["blank lines at its end", (t: string) => `${t}\n\n`],
    ["other quotes in its fields", (t: string) => t.replace("title: STORY-1", 'title: "STORY-1"')],
  ])("is the same card: %s", (_name, change) => {
    expect(sameCard(change(text), text)).toBe(true);
  });

  it.each([
    ["another title", (t: string) => t.replace("title: STORY-1", "title: Other")],
    ["another word in its text", (t: string) => t.replace("I write", "I read")],
    ["a card that can't be read", () => "someone else's text\n"],
    ["nothing", () => ""],
  ])("is another card: %s", (_name, change) => {
    expect(sameCard(change(text), text)).toBe(false);
  });

  it("compares texts that aren't cards but for line ends and trailing spaces", () => {
    expect(sameCard("a\r\nb  \r\n\r\n", "a\nb\n")).toBe(true);
    expect(sameCard("a\nb\n", "a\n b\n")).toBe(false);
    expect(sameCard("a\nb\n", "a\nc\n")).toBe(false);
  });
});
