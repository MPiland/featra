/**
 * STORY-76: annotations sent with a message, their screenshots and details block (chat-images.ts, ADR 0049). Files are read from a real temp data
 * folder; the chat runs through the real session manager and Claude adapter, with only the Agent SDK's `query` fake.
 * An adapter that takes no images is the Claude adapter without that capability, as a provider without it would be.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChatError } from "../src/chat-error.ts";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import type { SentAnnotation } from "@featra/work-format/annotations";
import {
  IMAGE_MESSAGES,
  IMAGE_READ_BYTES,
  annotationMessage,
  attachmentsDir,
  readAttachments,
} from "../src/chat-images.ts";
import { CLAUDE_IMAGES, userMessage } from "../src/claude-input.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import type { ImageAttachment, ProviderAdapter } from "../src/provider.ts";
import { chat, closeChats } from "./chat-fixture.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { pngFile } from "./png-file.ts";
import { until } from "./until.ts";

let dataDir: string;
let folder: string;
const png = (name: string) => join(folder, name);
const one = pngFile(1200, 800, "one");
const two = pngFile(640, 480, "two");
/** Wider than Claude takes: listed by path. */
const wide = pngFile(CLAUDE_IMAGES.maxSide + 1, 100, "wide");
/** Whether this machine lets a test make a file symlink (Windows needs Developer Mode or admin for one). */
let fileLinks = true;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-images-"));
  folder = join(attachmentsDir(dataDir), "send-1");
  await mkdir(folder, { recursive: true });
  await writeFile(png("annotation-1.png"), one);
  await writeFile(png("annotation-2.png"), two);
  await writeFile(png("wide.png"), wide);
  await writeFile(png("unheaded.png"), "not a png");
  await writeFile(png("notes.txt"), "text");
  await mkdir(png("folder.png"));
  await writeFile(join(dataDir, "outside.png"), pngFile(10, 10, "outside"));
  // Links inside the attachments folder that point out of it: a folder junction, and a file symlink where allowed.
  await symlink(dataDir, png("linked"), "junction");
  await symlink(join(dataDir, "outside.png"), png("link.png"), "file").catch(() => {
    fileLinks = false;
  });
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

afterEach(closeChats);

const image = (name: string, over: Partial<ImageAttachment> = {}): ImageAttachment => ({
  name,
  path: `/data/attachments/s/${name}`,
  mime: "image/png",
  bytes: 10,
  width: 10,
  height: 10,
  data: "AAAA",
  ...over,
});

describe("reading the images the window sent", () => {
  it("reads each PNG in the attachments folder, in order", async () => {
    const images = await readAttachments(dataDir, [png("annotation-2.png"), png("annotation-1.png")], CLAUDE_IMAGES);
    expect(images.map((i) => [i.name, i.bytes, i.width, i.height, i.data])).toEqual([
      ["annotation-2.png", two.length, 640, 480, two.toString("base64")],
      ["annotation-1.png", one.length, 1200, 800, one.toString("base64")],
    ]);
    expect(images.every((i) => i.mime === "image/png" && i.path.endsWith(i.name))).toBe(true);
  });

  it("reads the bytes only of the images the agent will take", async () => {
    const paths = [png("annotation-1.png"), png("wide.png"), png("unheaded.png")];
    const images = await readAttachments(dataDir, paths, CLAUDE_IMAGES);
    expect(images.map((i) => [i.name, i.width, i.data !== null])).toEqual([
      ["annotation-1.png", 1200, true],
      ["wide.png", CLAUDE_IMAGES.maxSide + 1, false],
      ["unheaded.png", null, false],
    ]);
    expect((await readAttachments(dataDir, paths, undefined)).map((i) => i.data)).toEqual([null, null, null]);
  });

  it("reads nothing, and needs no folder, for a message without images", async () => {
    expect(await readAttachments(join(dataDir, "none"), [])).toEqual([]);
  });

  it.each([
    ["a file outside the attachments folder", () => join(dataDir, "outside.png")],
    ["a path that climbs out of it", () => join(folder, "..", "..", "outside.png")],
    ["a relative path", () => "send-1/annotation-1.png"],
    ["a file that isn't a PNG", () => png("notes.txt")],
    ["a folder", () => png("folder.png")],
    ["a file that isn't there", () => png("annotation-9.png")],
    ["a file through a folder link that points out of it", () => join(png("linked"), "outside.png")],
  ])("refuses %s", async (_, path) => {
    const read = readAttachments(dataDir, [png("annotation-1.png"), path()]);
    await expect(read).rejects.toBeInstanceOf(ChatError);
    await expect(read).rejects.toThrow(IMAGE_MESSAGES.outside);
  });

  it("refuses a file link in the folder that points out of it", async ({ skip }) => {
    if (!fileLinks) skip();
    await expect(readAttachments(dataDir, [png("link.png")], CLAUDE_IMAGES)).rejects.toThrow(IMAGE_MESSAGES.outside);
  });

  it("refuses any image when the app has no attachments folder", async () => {
    await expect(readAttachments(join(dataDir, "none"), [png("annotation-1.png")])).rejects.toThrow(
      IMAGE_MESSAGES.outside,
    );
  });
});

const sentOn = (number: number, url: string, screenshot: string | null): SentAnnotation => ({
  number,
  comment: `Fix ${number}`,
  screenshot,
  page: {
    kind: "elements",
    url,
    viewport: { width: 800, height: 600, dpr: 1, device: null },
    elements: [{ selector: "#buy", tag: "h2", role: null, box: null, snippet: "<h2>Plans</h2>", styles: {} }],
    region: null,
    consoleErrors: ["Boom"],
    source: null,
  },
});
const local = (n: number, shot: string | null = `/data/attachments/s/${n}.png`) =>
  sentOn(n, "http://localhost:5173/?q=1", shot);
const named = (m: ReturnType<typeof annotationMessage>) => fences(m.details ?? "")[0];
/** The JSON of each fenced block in `text`, in order. */
const fences = (text: string) =>
  [...text.matchAll(/^(`{3,})json\n([\s\S]*?)\n\1$/gm)].map(
    (m) => JSON.parse(m[2] ?? "") as { annotations: { number: number; screenshot: unknown }[] },
  );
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
});

describe("a message sent with annotations", () => {
  it("gives Claude the typed text, then each screenshot as a base64 PNG, then the details block (AC4)", async () => {
    const c = await chat();
    const paths = [png("annotation-1.png"), png("annotation-2.png")];
    const images = await readAttachments(dataDir, paths, CLAUDE_IMAGES);
    c.manager.send(c.id, "Make these match.", images, [local(1, paths[0]), local(2, paths[1])]);
    const run = await c.run();
    const blocks = JSON.parse(run.heard[0]!) as { type: string; text?: string }[];
    expect(blocks.slice(0, 3)).toEqual([
      { type: "text", text: "Make these match." },
      { type: "image", source: { type: "base64", media_type: "image/png", data: one.toString("base64") } },
      { type: "image", source: { type: "base64", media_type: "image/png", data: two.toString("base64") } },
    ]);
    expect(blocks).toHaveLength(4);
    expect(blocks[3]?.type).toBe("text");
    expect(blocks[3]?.text?.startsWith(`${DETAILS_COPY.header}\n\n`)).toBe(true);
    expect(blocks[3]?.text).toContain(DETAILS_COPY.pageText);
    expect(c.view().items[0]).toEqual({
      kind: "user",
      key: expect.any(String) as string,
      text: "Make these match.",
      annotations: [
        { number: 1, comment: "Fix 1", kind: "heading", text: "Plans", screenshot: images[0]!.path },
        { number: 2, comment: "Fix 2", kind: "heading", text: "Plans", screenshot: images[1]!.path },
      ],
    });
    run.say(sdk.init(), sdk.success("ok"));
    await until(() => !c.view().running);
  });

  it("sends annotations without typed text as screenshots and details alone", async () => {
    const c = await chat();
    const images = await readAttachments(dataDir, [png("annotation-1.png")], CLAUDE_IMAGES);
    c.manager.send(c.id, "", images, [sentOn(1, "https://example.com/", png("annotation-1.png"))]);
    const blocks = JSON.parse((await c.run()).heard[0]!) as { type: string; text?: string }[];
    expect(blocks.map((b) => b.type)).toEqual(["image", "text"]);
    expect(blocks[1]?.text).toContain(DETAILS_COPY.external([1]));
    expect(blocks[1]?.text).not.toContain("Plans");
    expect(c.view().items[0]).toMatchObject({ kind: "user", text: "" });
  });

  it("sends a message without annotations as plain text, as before", async () => {
    const c = await chat();
    c.send("hello");
    expect((await c.run()).heard).toEqual(["hello"]);
  });

  it("names the screenshots' files in the details block for an agent that takes no images (AC4)", async () => {
    const claude = fakeClaude();
    const real = createClaudeProvider(claude.deps);
    const noImages: ProviderAdapter = {
      ...real,
      start: (options) => ({ ...real.start(options), images: undefined }),
    };
    const c = await chat("developer", claude, { providers: [noImages] });
    const images = await readAttachments(dataDir, [png("annotation-1.png")], undefined);
    c.manager.send(c.id, "Look.", images, [local(1, png("annotation-1.png"))]);
    const blocks = JSON.parse((await c.run()).heard[0]!) as { type: string; text?: string }[];
    expect(blocks.map((b) => b.type)).toEqual(["text", "text"]);
    expect(blocks[0]?.text).toBe("Look.");
    expect(fences(blocks[1]?.text ?? "")[0]?.annotations[0]?.screenshot).toEqual({
      file: "annotation-1.png",
      path: images[0]!.path,
      attached: false,
    });
  });
});
