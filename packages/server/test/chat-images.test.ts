/**
 * STORY-76 AC2 and AC4: images sent with a message (chat-images.ts, ADR 0049). Files are read from a real temp data
 * folder; the chat runs through the real session manager and Claude adapter, with only the Agent SDK's `query` fake.
 * An adapter that takes no images is the Claude adapter without that capability, as a provider without it would be.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChatError } from "../src/chat-error.ts";
import { IMAGE_MESSAGES, IMAGE_READ_BYTES, attachmentsDir, imageMessage, readAttachments } from "../src/chat-images.ts";
import { CLAUDE_IMAGES } from "../src/claude-input.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import type { ImageAttachment, ProviderAdapter } from "../src/provider.ts";
import { chat, closeChats } from "./chat-fixture.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { until } from "./until.ts";

let dataDir: string;
let folder: string;
const png = (name: string) => join(folder, name);

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-images-"));
  folder = join(attachmentsDir(dataDir), "send-1");
  await mkdir(folder, { recursive: true });
  await writeFile(png("annotation-1.png"), "one");
  await writeFile(png("annotation-2.png"), "two");
  await writeFile(png("notes.txt"), "text");
  await mkdir(png("folder.png"));
  await writeFile(join(dataDir, "outside.png"), "outside");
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
  data: "AAAA",
  ...over,
});

describe("reading the images the window sent", () => {
  it("reads each PNG in the attachments folder, in order", async () => {
    const images = await readAttachments(dataDir, [png("annotation-2.png"), png("annotation-1.png")]);
    expect(images.map((i) => [i.name, i.bytes, Buffer.from(i.data!, "base64").toString()])).toEqual([
      ["annotation-2.png", 3, "two"],
      ["annotation-1.png", 3, "one"],
    ]);
    expect(images.every((i) => i.mime === "image/png" && i.path.endsWith(i.name))).toBe(true);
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
  ])("refuses %s", async (_, path) => {
    const read = readAttachments(dataDir, [png("annotation-1.png"), path()]);
    await expect(read).rejects.toBeInstanceOf(ChatError);
    await expect(read).rejects.toThrow(IMAGE_MESSAGES.outside);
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
    const takes = { maxCount: 2, maxBytes: 100 };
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

  it("leaves a message without images as it is", () => {
    expect(imageMessage("Look.\n", [], CLAUDE_IMAGES)).toEqual({ text: "Look.\n", attached: [] });
  });

  it("keeps Claude's limits within what its API takes", () => {
    expect(CLAUDE_IMAGES.maxBytes).toBeLessThanOrEqual(IMAGE_READ_BYTES);
    expect(CLAUDE_IMAGES.maxBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
  });
});

describe("a message sent with images", () => {
  it("gives Claude the text, then each image as a base64 PNG, and the transcript shows what was sent (AC2)", async () => {
    const c = await chat();
    const images = await readAttachments(dataDir, [png("annotation-1.png"), png("annotation-2.png")]);
    c.manager.send(c.id, "## Annotation 1", images);
    const run = await c.run();
    const said = `## Annotation 1\n\n${IMAGE_MESSAGES.attached(["annotation-1.png", "annotation-2.png"])}`;
    expect(JSON.parse(run.heard[0]!)).toEqual([
      { type: "text", text: said },
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: Buffer.from("one").toString("base64") },
      },
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: Buffer.from("two").toString("base64") },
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
    const images = await readAttachments(dataDir, [png("annotation-1.png")]);
    c.manager.send(c.id, "## Annotation 1", images);
    const run = await c.run();
    expect(run.heard).toEqual([`## Annotation 1\n\n${IMAGE_MESSAGES.listed}\n- annotation-1.png: ${images[0]!.path}`]);
  });
});
