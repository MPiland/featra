/**
 * STORY-76 AC2 and AC4: images sent with a message (chat-images.ts, ADR 0049). Files are read from a real temp data
 * folder; the chat runs through the real session manager and Claude adapter, with only the Agent SDK's `query` fake.
 * An adapter that takes no images is the Claude adapter without that capability, as a provider without it would be.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChatError } from "../src/chat-error.ts";
import { IMAGE_MESSAGES, IMAGE_READ_BYTES, attachmentsDir, imageMessage, readAttachments } from "../src/chat-images.ts";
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

describe("which images go to the agent", () => {
  it("attaches every image an agent that takes images can take, and says so after the text", () => {
    const { text, attached } = imageMessage("Look.\n", [image("a.png"), image("b.png")], CLAUDE_IMAGES);
    expect(attached.map((i) => i.name)).toEqual(["a.png", "b.png"]);
    expect(text).toBe(`Look.\n\n${IMAGE_MESSAGES.attached(["a.png", "b.png"])}`);
  });

  it("lists each image's file when the agent takes no images (AC4)", () => {
    const { text, attached } = imageMessage("Look.", [image("a.png"), image("b.png")], undefined);
    expect(attached).toEqual([]);
    expect(text).toBe(
      [
        "Look.",
        `${IMAGE_MESSAGES.listed}\n- a.png: /data/attachments/s/a.png\n- b.png: /data/attachments/s/b.png`,
      ].join("\n\n"),
    );
  });

  it("lists an image over the agent's count or size, or too large to read, and attaches the rest", () => {
    const takes = { maxCount: 2, maxBytes: 100, maxTotalBytes: 1000, maxSide: 2000 };
    const { text, attached } = imageMessage(
      "Look.",
      [
        image("a.png"),
        image("big.png", { bytes: 101 }),
        image("unread.png", { data: null }),
        image("b.png"),
        image("c.png"),
      ],
      takes,
    );
    expect(attached.map((i) => i.name)).toEqual(["a.png", "b.png"]);
    expect(text).toContain(IMAGE_MESSAGES.attached(["a.png", "b.png"]));
    expect(text).toContain(
      `${IMAGE_MESSAGES.listed}\n- big.png: /data/attachments/s/big.png\n- unread.png: /data/attachments/s/unread.png\n- c.png: /data/attachments/s/c.png`,
    );
  });

  it("lists an image over the agent's sides, without a size, or past its total bytes, and attaches the rest", () => {
    const takes = { maxCount: 10, maxBytes: 100, maxTotalBytes: 150, maxSide: 2000 };
    const { text, attached } = imageMessage(
      "Look.",
      [
        image("a.png", { bytes: 60 }),
        image("wide.png", { width: 2001 }),
        image("tall.png", { height: 2001 }),
        image("unsized.png", { width: null, height: null }),
        image("b.png", { bytes: 60 }),
        image("over.png", { bytes: 60 }),
        image("c.png", { bytes: 30 }),
      ],
      takes,
    );
    expect(attached.map((i) => i.name)).toEqual(["a.png", "b.png", "c.png"]);
    expect(text).toContain(
      `${IMAGE_MESSAGES.listed}\n- wide.png: /data/attachments/s/wide.png\n- tall.png: /data/attachments/s/tall.png\n- unsized.png: /data/attachments/s/unsized.png\n- over.png: /data/attachments/s/over.png`,
    );
  });

  it("leaves a message without images as it is", () => {
    expect(imageMessage("Look.\n", [], CLAUDE_IMAGES)).toEqual({ text: "Look.\n", attached: [] });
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
    const { text, attached } = imageMessage("Look.", fullest, CLAUDE_IMAGES);
    expect(attached.length).toBeGreaterThan(0);
    // The fullest message, as Claude is sent it, is within a third of a request: three of them in the history fit.
    const sent = JSON.stringify(userMessage(text, null, attached));
    expect(Buffer.byteLength(sent)).toBeLessThanOrEqual((32 * 1024 * 1024) / 3);
  });
});

describe("a message sent with images", () => {
  it("gives Claude the text, then each image as a base64 PNG, and the transcript shows what was sent (AC2)", async () => {
    const c = await chat();
    const images = await readAttachments(dataDir, [png("annotation-1.png"), png("annotation-2.png")], CLAUDE_IMAGES);
    c.manager.send(c.id, "## Annotation 1", images);
    const run = await c.run();
    const said = `## Annotation 1\n\n${IMAGE_MESSAGES.attached(["annotation-1.png", "annotation-2.png"])}`;
    expect(JSON.parse(run.heard[0]!)).toEqual([
      { type: "text", text: said },
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: one.toString("base64") },
      },
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: two.toString("base64") },
      },
    ]);
    expect(c.view().items[0]).toMatchObject({ kind: "user", text: said });
    run.say(sdk.init(), sdk.success("ok"));
    await until(() => !c.view().running);
  });

  it("sends a message without images as plain text, as before", async () => {
    const c = await chat();
    c.send("hello");
    expect((await c.run()).heard).toEqual(["hello"]);
  });

  it("lists the images' files in the text for an agent that takes no images (AC4)", async () => {
    const claude = fakeClaude();
    const real = createClaudeProvider(claude.deps);
    const noImages: ProviderAdapter = {
      ...real,
      start: (options) => ({ ...real.start(options), images: undefined }),
    };
    const c = await chat("developer", claude, { providers: [noImages] });
    const images = await readAttachments(dataDir, [png("annotation-1.png")], undefined);
    c.manager.send(c.id, "## Annotation 1", images);
    const run = await c.run();
    expect(run.heard).toEqual([`## Annotation 1\n\n${IMAGE_MESSAGES.listed}\n- annotation-1.png: ${images[0]!.path}`]);
  });
});
