/**
 * STORY-76: the window's drafts (composer-drafts.ts, ADR 0049). A chat's unsent draft is kept here until it is sent or
 * discarded, so it outlives its composer; and two Sends into one chat read as one draft, numbered on under one header,
 * each screenshot named apart. The take is the main process's (its naming is proved in apps/desktop), given here.
 */
import { describe, expect, it, vi } from "vitest";
import { screenshotName } from "@featra/work-format/attachments";
import { DRAFT_COPY } from "../src/annotation-draft.ts";
import type { Annotation, TakenAnnotations } from "../src/annotations.ts";
import { EMPTY_DRAFT, createComposerDrafts, draftSend } from "../src/components/chat/composer-drafts.ts";

const annotation = (id: string): Annotation => ({
  id,
  comment: `Comment ${id}`,
  kind: "elements",
  elements: [{ selector: "#save", tag: "button", snippet: "", styles: {} }],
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

describe("two Sends into one chat", () => {
  it("read as one draft: one header, numbered on, every screenshot named apart", async () => {
    const drafts = createComposerDrafts();
    expect(await draftSend(drafts, "chat", take("one", "a1", "a2"))).toBe(true);
    expect(await draftSend(drafts, "chat", take("two", "a3", "a4"))).toBe(true);
    const { text, images, annotations } = drafts.get("chat");
    expect(text.split(DRAFT_COPY.header)).toHaveLength(2);
    expect(text.startsWith(DRAFT_COPY.header)).toBe(true);
    expect(text.match(/^## Annotation \d+$/gm)).toEqual([1, 2, 3, 4].map(DRAFT_COPY.title));
    expect(text.match(/^> .*$/gm)).toEqual(["> Comment a1", "> Comment a2", "> Comment a3", "> Comment a4"]);
    expect(images.map((i) => i.name)).toEqual([1, 2, 3, 4].map(screenshotName));
    expect(annotations).toBe(4);
  });

  it("numbers from 1 again once the draft is sent or discarded", async () => {
    const drafts = createComposerDrafts();
    await draftSend(drafts, "chat", take("one", "a1", "a2"));
    drafts.set("chat", EMPTY_DRAFT);
    await draftSend(drafts, "chat", take("two", "a3"));
    expect(drafts.get("chat").text.startsWith(`${DRAFT_COPY.header}\n\n${DRAFT_COPY.title(1)}\n\n> Comment a3`)).toBe(
      true,
    );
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
    const typed = { text: "Half a thought", images: [] };
    drafts.set("a", typed);
    expect(drafts.get("a")).toBe(typed);
    expect(drafts.get("b")).toBe(EMPTY_DRAFT);
    drafts.set("a", { text: "", images: [] });
    expect(drafts.get("a")).toBe(EMPTY_DRAFT);
  });

  it("takes a Send after what the user already typed, and marks it landed until its composer has shown it", async () => {
    const drafts = createComposerDrafts();
    drafts.set("chat", { text: "First, mine.", images: [] });
    await draftSend(drafts, "chat", take("one", "a1"));
    expect(drafts.get("chat").text.startsWith(`First, mine.\n\n${DRAFT_COPY.header}`)).toBe(true);
    expect(drafts.landed("chat")).toBe(true);
    drafts.seen("chat");
    expect(drafts.landed("chat")).toBe(false);
  });

  it("tells the chat's watchers of each change, and stops when they unsubscribe", () => {
    const drafts = createComposerDrafts();
    const heard = vi.fn<() => void>();
    const stop = drafts.watch("chat", heard);
    drafts.set("chat", { text: "a", images: [] });
    drafts.put("chat", { text: "b", images: [] });
    drafts.set("other", { text: "c", images: [] });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    drafts.set("chat", EMPTY_DRAFT);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
