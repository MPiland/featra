/**
 * STORY-76: the window's drafts (composer-drafts.ts, ADR 0049). A chat's unsent draft is kept here until it is sent or
 * discarded, so it outlives its composer; and two Sends into one chat join one set of annotations, numbered on, each
 * screenshot named apart. The take is the main process's (its naming is proved in apps/desktop), given here.
 */
import { describe, expect, it, vi } from "vitest";
import { screenshotName } from "@featra/work-format/attachments";
import { withoutAllAnnotations, withoutAnnotation } from "../src/annotation-draft.ts";
import type { Annotation, TakenAnnotations } from "../src/annotations.ts";
import { addComment } from "../src/line-comment-draft.ts";
import { EMPTY_DRAFT, createComposerDrafts, draftSend } from "../src/components/chat/composer-drafts.ts";

const annotation = (id: string): Annotation => ({
  id,
  comment: `Comment ${id}`,
  kind: "elements",
  elements: [{ selector: "#save", tag: "button", role: null, box: null, snippet: "", styles: {} }],
  region: null,
  url: "http://localhost:5173/",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot: "data:image/png;base64,iVBORw0KGgo=",
  consoleErrors: [],
  source: null,
});

/** A take of `ids`, its screenshots saved into a folder of their own and named on from `first`, as main names them. */
const take =
  (folder: string, ...ids: string[]) =>
  async (first: number): Promise<TakenAnnotations> => ({
    list: ids.map(annotation),
    files: ids.map((_, i) => `/data/attachments/${folder}/${screenshotName(first + i)}`),
  });
const numbers = (drafts: ReturnType<typeof createComposerDrafts>, chat = "chat") =>
  drafts.get(chat).annotations.map((a) => a.number);

describe("two Sends into one chat", () => {
  it("join one set of annotations: numbered on, every screenshot named apart, the box left empty", async () => {
    const drafts = createComposerDrafts();
    expect(await draftSend(drafts, "chat", take("one", "a1", "a2"))).toBe(true);
    expect(await draftSend(drafts, "chat", take("two", "a3", "a4"))).toBe(true);
    const { text, annotations } = drafts.get("chat");
    expect(text).toBe("");
    expect(annotations.map((a) => [a.number, a.comment])).toEqual([
      [1, "Comment a1"],
      [2, "Comment a2"],
      [3, "Comment a3"],
      [4, "Comment a4"],
    ]);
    expect(annotations.map((a) => a.screenshot?.path.split("/").at(-1))).toEqual([1, 2, 3, 4].map(screenshotName));
  });

  it("numbers on from the highest left after one is deleted, never giving a number twice", async () => {
    const drafts = createComposerDrafts();
    await draftSend(drafts, "chat", take("one", "a1", "a2"));
    drafts.set("chat", withoutAnnotation(drafts.get("chat"), 1));
    const first = vi.fn<(n: number) => Promise<TakenAnnotations>>(take("two", "a3"));
    await draftSend(drafts, "chat", first);
    expect(first).toHaveBeenCalledWith(3);
    expect(numbers(drafts)).toEqual([2, 3]);
  });

  it("numbers on past the highest even after that one is deleted, or all are cleared", async () => {
    const drafts = createComposerDrafts();
    await draftSend(drafts, "chat", take("one", "a1", "a2"));
    drafts.set("chat", withoutAnnotation(drafts.get("chat"), 2));
    await draftSend(drafts, "chat", take("two", "a3"));
    expect(numbers(drafts)).toEqual([1, 3]);
    drafts.set("chat", withoutAllAnnotations(drafts.get("chat")));
    await draftSend(drafts, "chat", take("three", "a4"));
    expect(numbers(drafts)).toEqual([4]);
  });

  it("numbers from 1 again once the draft is sent or discarded", async () => {
    const drafts = createComposerDrafts();
    await draftSend(drafts, "chat", take("one", "a1", "a2"));
    drafts.set("chat", EMPTY_DRAFT);
    await draftSend(drafts, "chat", take("two", "a3"));
    expect(numbers(drafts)).toEqual([1]);
  });

  it("puts nothing when the pane had nothing to take", async () => {
    const drafts = createComposerDrafts();
    expect(await draftSend(drafts, "chat", take("none"))).toBe(false);
    expect(drafts.get("chat")).toBe(EMPTY_DRAFT);
    expect(drafts.landed("chat")).toBe(false);
  });
});

describe("a chat's unsent draft", () => {
  it("is kept until it is emptied, and each chat has its own", () => {
    const drafts = createComposerDrafts();
    const typed = { text: "Half a thought", annotations: [] };
    drafts.set("a", typed);
    expect(drafts.get("a")).toBe(typed);
    expect(drafts.get("b")).toBe(EMPTY_DRAFT);
    drafts.set("a", { text: "", annotations: [] });
    expect(drafts.get("a")).toBe(EMPTY_DRAFT);
  });

  it("keeps what the user already typed when a Send lands, and marks it landed until its composer has shown it", async () => {
    const drafts = createComposerDrafts();
    drafts.set("chat", { text: "First, mine.", annotations: [] });
    await draftSend(drafts, "chat", take("one", "a1"));
    expect(drafts.get("chat").text).toBe("First, mine.");
    expect(numbers(drafts)).toEqual([1]);
    expect(drafts.landed("chat")).toBe(true);
    drafts.seen("chat");
    expect(drafts.landed("chat")).toBe(false);
  });

  it("keeps its comments on changed lines when a Send lands", async () => {
    const drafts = createComposerDrafts();
    const lines = [{ kind: "added" as const, text: "2", old: null, new: 2 }];
    const near = { parts: [["+2"]], part: 0, at: 0 };
    drafts.set("chat", addComment(EMPTY_DRAFT, { path: "a.ts", lines, near, comment: "Why?" }));
    const { comments } = drafts.get("chat");
    await draftSend(drafts, "chat", take("one", "a1"));
    expect(drafts.get("chat").comments).toEqual(comments);
    expect(numbers(drafts)).toEqual([1]);
  });

  it("tells the chat's watchers of each change, and stops when they unsubscribe", async () => {
    const drafts = createComposerDrafts();
    const heard = vi.fn<() => void>();
    const stop = drafts.watch("chat", heard);
    drafts.set("chat", { text: "a", annotations: [] });
    await draftSend(drafts, "chat", take("one", "a1"));
    drafts.set("other", { text: "c", annotations: [] });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    drafts.set("chat", EMPTY_DRAFT);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
