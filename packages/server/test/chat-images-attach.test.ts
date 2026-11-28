/**
 * STORY-76: which of a message's screenshots go to the agent as images, and how the details block names each
 * (chat-images.ts, ADR 0049): within what the agent takes, in order, the rest named by their path.
 */
import { describe, expect, it } from "vitest";
import { SCREENSHOT_MAX_SIDE } from "@featra/work-format/attachments";
import { IMAGE_READ_BYTES, annotationMessage } from "../src/chat-images.ts";
import { CLAUDE_IMAGES, userMessage } from "../src/claude-input.ts";
import { fences, image, local } from "./chat-images-fixture.ts";

const named = (m: ReturnType<typeof annotationMessage>) => fences(m.details ?? "")[0];
const shots = (m: ReturnType<typeof annotationMessage>) => named(m)?.annotations.map((a) => a.screenshot);
describe("which screenshots go to the agent", () => {
  it("attaches every screenshot an agent that takes images can take, and names each in the details block", () => {
    const m = annotationMessage([local(1), local(2)], [image("a.png"), image("b.png")], CLAUDE_IMAGES);
    expect(m.attached.map((i) => i.name)).toEqual(["a.png", "b.png"]);
    expect(shots(m)).toEqual([
      { file: "a.png", path: "/data/attachments/s/a.png", attached: true },
      { file: "b.png", path: "/data/attachments/s/b.png", attached: true },
    ]);
  });

  it("names each screenshot by its path, unattached, when the agent takes no images (AC4)", () => {
    const m = annotationMessage([local(1), local(2)], [image("a.png"), image("b.png")], undefined);
    expect(m.attached).toEqual([]);
    expect(shots(m)).toEqual([
      { file: "a.png", path: "/data/attachments/s/a.png", attached: false },
      { file: "b.png", path: "/data/attachments/s/b.png", attached: false },
    ]);
  });

  it("names one over the agent's count or size, or too large to read, unattached, and attaches the rest", () => {
    const takes = { maxCount: 2, maxBytes: 100, maxTotalBytes: 1000, maxSide: 2000 };
    const names = ["a.png", "big.png", "unread.png", "b.png", "c.png"];
    const m = annotationMessage(
      names.map((_, i) => local(i + 1)),
      [
        image("a.png"),
        image("big.png", { bytes: 101 }),
        image("unread.png", { data: null }),
        image("b.png"),
        image("c.png"),
      ],
      takes,
    );
    expect(m.attached.map((i) => i.name)).toEqual(["a.png", "b.png"]);
    expect(shots(m)?.map((s) => (s as { attached: boolean }).attached)).toEqual([true, false, false, true, false]);
  });

  it("names one over the agent's sides, without a size, or past its total bytes, unattached, and attaches the rest", () => {
    const takes = { maxCount: 10, maxBytes: 100, maxTotalBytes: 150, maxSide: 2000 };
    const list = [
      image("a.png", { bytes: 60 }),
      image("wide.png", { width: 2001 }),
      image("tall.png", { height: 2001 }),
      image("unsized.png", { width: null, height: null }),
      image("b.png", { bytes: 60 }),
      image("over.png", { bytes: 60 }),
      image("c.png", { bytes: 30 }),
    ];
    const m = annotationMessage(
      list.map((_, i) => local(i + 1)),
      list,
      takes,
    );
    expect(m.attached.map((i) => i.name)).toEqual(["a.png", "b.png", "c.png"]);
    expect(shots(m)?.map((s) => (s as { attached: boolean }).attached)).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  it("pairs the screenshots read with the annotations that have one, in order", () => {
    const m = annotationMessage([local(1), local(2, null), local(3)], [image("a.png"), image("c.png")], CLAUDE_IMAGES);
    expect(shots(m)).toEqual([
      { file: "a.png", path: "/data/attachments/s/a.png", attached: true },
      null,
      { file: "c.png", path: "/data/attachments/s/c.png", attached: true },
    ]);
    expect(m.summaries.map((s) => [s.number, s.screenshot])).toEqual([
      [1, "/data/attachments/s/a.png"],
      [2, null],
      [3, "/data/attachments/s/c.png"],
    ]);
  });

  it("gives nothing for a message without annotations", () => {
    expect(annotationMessage([], [], CLAUDE_IMAGES)).toEqual({ attached: [], details: null, summaries: [] });
  });

  it("keeps Claude's limits within what its API takes", () => {
    expect(CLAUDE_IMAGES.maxBytes).toBeLessThanOrEqual(IMAGE_READ_BYTES);
    expect(CLAUDE_IMAGES.maxBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
    // The API's limits on what it is sent: 5 MB an image as base64, 32 MB a request, and 2000 px a side once a request
    // carries more than 20 images, as the images of earlier messages pile up in it.
    expect(CLAUDE_IMAGES.maxSide).toBeLessThanOrEqual(2000);
    const data = Buffer.alloc(CLAUDE_IMAGES.maxBytes).toString("base64");
    expect(data.length).toBeLessThanOrEqual(5 * 1024 * 1024);
    const fullest = Array.from({ length: CLAUDE_IMAGES.maxCount + 1 }, (_, i) =>
      image(`${i}.png`, { bytes: CLAUDE_IMAGES.maxBytes, width: CLAUDE_IMAGES.maxSide, data }),
    );
    const { attached, details } = annotationMessage(
      fullest.map((_, i) => local(i + 1)),
      fullest,
      CLAUDE_IMAGES,
    );
    expect(attached.length).toBeGreaterThan(0);
    // The fullest message, as Claude is sent it, is within a third of a request: three of them in the history fit.
    const sent = JSON.stringify(userMessage("Look.", null, attached, details ?? undefined));
    expect(Buffer.byteLength(sent)).toBeLessThanOrEqual((32 * 1024 * 1024) / 3);
  });

  it("attaches a marked screenshot at the longest side the desktop saves one", () => {
    expect(SCREENSHOT_MAX_SIDE).toBeLessThanOrEqual(CLAUDE_IMAGES.maxSide);
    const marked = image("tall.png", { width: 1600, height: SCREENSHOT_MAX_SIDE });
    expect(annotationMessage([local(1)], [marked], CLAUDE_IMAGES).attached).toEqual([marked]);
  });
});
