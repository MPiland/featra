/**
 * STORY-76: annotations sent with a message, their screenshots and details block (chat-images.ts, ADR 0049). Files are
 * read from a real temp data folder; the chat runs through the real session manager and Claude adapter, with only the
 * Agent SDK's `query` fake. An adapter that takes no images is the Claude adapter without that capability, as a
 * provider without it would be. Which screenshots are attached is chat-images-attach.test.ts's.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChatError } from "../src/chat-error.ts";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import { IMAGE_MESSAGES, attachmentsDir, readAttachments } from "../src/chat-images.ts";
import { CLAUDE_IMAGES } from "../src/claude-input.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import type { ProviderAdapter } from "../src/provider.ts";
import { chat, closeChats } from "./chat-fixture.ts";
import { fences, local, sentOn } from "./chat-images-fixture.ts";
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
