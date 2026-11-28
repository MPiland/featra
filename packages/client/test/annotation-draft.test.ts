/**
 * STORY-76 AC2: the annotations Send puts in a composer (annotation-draft.ts, ADR 0049): attachments beside the box,
 * never text in it. Pure: no model is asked. Each keeps its number (drawn on its screenshot), comment, saved
 * screenshot and page, and goes to `chat.send` with the screenshot's path.
 */
import { describe, expect, it } from "vitest";
import {
  draftAnnotations,
  nextNumber,
  sentAnnotations,
  withComment,
  withoutAnnotation,
  type ComposerDraft,
} from "../src/annotation-draft.ts";
import type { Annotation } from "../src/annotations.ts";

const SHOT = "data:image/png;base64,iVBORw0KGgo=";
const annotation = (id: string, over: Partial<Annotation> = {}): Annotation => ({
  id,
  comment: `Comment ${id}`,
  kind: "elements",
  elements: [
    {
      selector: "#save",
      tag: "button",
      role: null,
      box: { x: 4, y: 8, width: 60, height: 24 },
      snippet: '<button id="save">Save</button>',
      styles: { color: "rgb(0, 0, 0)" },
    },
  ],
  region: null,
  url: "http://localhost:5173/settings",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot: SHOT,
  consoleErrors: [],
  source: null,
  ...over,
});
const draft = (...numbers: number[]): ComposerDraft => ({
  text: "Mine",
  annotations: draftAnnotations(
    { list: numbers.map((n) => annotation(`a${n}`)), files: numbers.map((n) => `/data/a/annotation-${n}.png`) },
    1,
  ).map((a, i) => Object.assign({}, a, { number: numbers[i] ?? 0 })),
});

describe("the annotations of a Send", () => {
  it("are numbered in order from the first number, each with its saved screenshot and its page", () => {
    const list = draftAnnotations(
      { list: [annotation("a1"), annotation("a2", { screenshot: null })], files: ["/data/x/annotation-3.png", null] },
      3,
    );
    expect(list.map((a) => [a.number, a.comment, a.screenshot])).toEqual([
      [3, "Comment a1", { path: "/data/x/annotation-3.png", preview: SHOT }],
      [4, "Comment a2", null],
    ]);
    const { id, comment, screenshot, ...page } = annotation("a1");
    expect([id, comment, screenshot]).toEqual(["a1", "Comment a1", SHOT]);
    expect(list[0]?.page).toEqual(page);
  });

  it("has no screenshot where main couldn't save one, though the pane had a picture", () => {
    const [a] = draftAnnotations({ list: [annotation("a1")], files: [null] }, 1);
    expect(a?.screenshot).toBeNull();
  });
});

describe("a draft's annotations, as the user changes them", () => {
  it("number the next Send on from the highest, so a deleted number is never given again", () => {
    expect(nextNumber({ text: "", annotations: [] })).toBe(1);
    expect(nextNumber(draft(1, 2, 3))).toBe(4);
    expect(nextNumber(withoutAnnotation(draft(1, 2, 3), 3))).toBe(3);
    expect(nextNumber(withoutAnnotation(draft(1, 2, 3), 1))).toBe(4);
  });

  it("change one comment, or delete one, and leave the others and the text as they were", () => {
    const edited = withComment(draft(1, 2), 2, "Bigger");
    expect(edited.annotations.map((a) => a.comment)).toEqual(["Comment a1", "Bigger"]);
    const deleted = withoutAnnotation(edited, 1);
    expect(deleted.annotations.map((a) => a.number)).toEqual([2]);
    expect(deleted.text).toBe("Mine");
  });

  it("go to chat.send with each screenshot's path, not its picture", () => {
    const sent = sentAnnotations(draft(1, 2));
    expect(sent.map((a) => [a.number, a.comment, a.screenshot])).toEqual([
      [1, "Comment a1", "/data/a/annotation-1.png"],
      [2, "Comment a2", "/data/a/annotation-2.png"],
    ]);
    expect(JSON.stringify(sent)).not.toContain("data:image");
    expect(sent[0]?.page.url).toBe("http://localhost:5173/settings");
  });
});
