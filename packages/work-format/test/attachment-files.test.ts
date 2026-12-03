/**
 * STORY-84 (ADR 0058): what kind an attached file is, read from its first bytes; its image size; what a provider takes;
 * the short reason one is refused before Send (AC5); the attachments block the agent is told of the files (AC3); and
 * the `chat.send` params that carry them.
 */
import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_COPY,
  FEATRA_FILE_MAX_BYTES,
  attachmentRefusal,
  formatBytes,
  imageSize,
  normalizeAttachmentRules,
  readAttachedFiles,
  safeFileName,
  savable,
  sniffKind,
  type AttachmentRules,
} from "../src/attachment-files.ts";
import {
  ATTACHMENTS_BLOCK_HEADER,
  attachmentsBlock,
  readAttachmentsBlock,
  readSentAttachments,
} from "../src/attachment-block.ts";
import { ATTACHMENT_LIMITS } from "../src/attachments.ts";
import { chatSendParams } from "../src/chat-send-params.ts";
import { normalizeChatEvent } from "../src/chat-events.ts";
import { normalizeControlState } from "../src/chat-controls.ts";

const bytes = (...b: number[]) => new Uint8Array(b);
const ascii = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const u32be = (n: number) => bytes(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const u16le = (n: number) => bytes(n & 255, n >>> 8);
const u16be = (n: number) => bytes(n >>> 8, n & 255);

const PNG_SIG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const png = (w: number, h: number) => join(PNG_SIG, u32be(13), ascii("IHDR"), u32be(w), u32be(h));
const gif = (w: number, h: number) => join(ascii("GIF89a"), u16le(w), u16le(h));
/** A JPEG with an APP0 segment before its SOF0 frame. */
const jpeg = (w: number, h: number) =>
  join(
    bytes(0xff, 0xd8),
    bytes(0xff, 0xe0),
    u16be(4),
    bytes(0, 0),
    bytes(0xff, 0xc0),
    u16be(11),
    bytes(8),
    u16be(h),
    u16be(w),
    bytes(3),
  );
const riff = (chunk: string, body: Uint8Array) =>
  join(ascii("RIFF"), u32be(0), ascii("WEBP"), ascii(chunk), u32be(body.length), body);

const RULES: AttachmentRules = { agent: "Claude Code", kinds: { image: 1000, text: 50 } };

describe("sniffKind: a file's kind from its first bytes, never its name", () => {
  it("knows the image types the Messages API takes", () => {
    expect(sniffKind(png(1, 1))).toEqual({ kind: "image", mime: "image/png" });
    expect(sniffKind(jpeg(1, 1))).toEqual({ kind: "image", mime: "image/jpeg" });
    expect(sniffKind(gif(1, 1))).toEqual({ kind: "image", mime: "image/gif" });
    expect(sniffKind(riff("VP8 ", new Uint8Array(20)))).toEqual({ kind: "image", mime: "image/webp" });
  });

  it("knows a PDF, text, and anything else", () => {
    expect(sniffKind(ascii("%PDF-1.7\n"))).toEqual({ kind: "pdf" });
    expect(sniffKind(ascii("# Notes\nline two"))).toEqual({ kind: "text" });
    expect(sniffKind(new Uint8Array(0))).toEqual({ kind: "text" });
    expect(sniffKind(bytes(0x4d, 0x5a, 0x90, 0x00))).toEqual({ kind: "other" });
    // A RIFF that isn't WebP (a WAV) is not an image.
    expect(sniffKind(join(ascii("RIFF"), u32be(0), ascii("WAVE"), bytes(0)))).toEqual({ kind: "other" });
  });
});

describe("imageSize: an image's size from its header", () => {
  it("reads PNG, GIF and JPEG", () => {
    expect(imageSize(png(640, 480), "image/png")).toEqual({ width: 640, height: 480 });
    expect(imageSize(gif(32, 16), "image/gif")).toEqual({ width: 32, height: 16 });
    expect(imageSize(jpeg(1920, 1080), "image/jpeg")).toEqual({ width: 1920, height: 1080 });
  });

  it("reads each kind of WebP", () => {
    // VP8: a 3-byte frame tag and the 3-byte start code, then the width and height.
    const lossy = join(bytes(0, 0, 0, 0x9d, 0x01, 0x2a), u16le(300), u16le(200));
    expect(imageSize(riff("VP8 ", lossy), "image/webp")).toEqual({ width: 300, height: 200 });
    // VP8L: a signature byte, then width-1 and height-1 in 14 bits each.
    const bits = (300 - 1) | ((200 - 1) << 14);
    const lossless = join(bytes(0x2f), u16le(bits & 0xffff), u16le(bits >>> 16));
    expect(imageSize(riff("VP8L", lossless), "image/webp")).toEqual({ width: 300, height: 200 });
    const extended = join(new Uint8Array(4), bytes(299 & 255, 299 >>> 8, 0), bytes(199, 0, 0));
    expect(imageSize(riff("VP8X", extended), "image/webp")).toEqual({ width: 300, height: 200 });
  });

  it("is null when the header is cut short or says nothing", () => {
    expect(imageSize(png(640, 480).subarray(0, 20), "image/png")).toBeNull();
    expect(imageSize(png(0, 480), "image/png")).toBeNull();
    expect(imageSize(bytes(0xff, 0xd8, 0xff, 0xd9), "image/jpeg")).toBeNull();
  });
});

describe("attachmentRefusal: why a provider refuses a file, before Send (AC5)", () => {
  it("takes a file of a kind it reads, within its size", () => {
    expect(attachmentRefusal({ name: "a.png", kind: "image", bytes: 1000 }, RULES)).toBeNull();
    expect(attachmentRefusal({ name: "a.txt", kind: "text", bytes: 50 }, RULES)).toBeNull();
  });

  it("refuses a kind it doesn't list, and anything not an image, PDF or text", () => {
    expect(attachmentRefusal({ name: "a.pdf", kind: "pdf", bytes: 1 }, RULES)).toBe(
      "a.pdf: Claude Code can't read this kind of file.",
    );
    expect(attachmentRefusal({ name: "a.exe", kind: "other", bytes: 1 }, RULES)).toBe(
      ATTACHMENT_COPY.kind("a.exe", "Claude Code"),
    );
  });

  it("refuses a file over its size, saying the most it takes", () => {
    expect(attachmentRefusal({ name: "a.txt", kind: "text", bytes: 51 }, RULES)).toBe(
      "a.txt is over 50 bytes, the most Claude Code takes.",
    );
  });

  it("never takes more than any provider can, whatever its rules say", () => {
    const loose: AttachmentRules = { agent: "X", kinds: { text: FEATRA_FILE_MAX_BYTES * 2 } };
    expect(attachmentRefusal({ name: "a.txt", kind: "text", bytes: FEATRA_FILE_MAX_BYTES + 1 }, loose)).toBe(
      "a.txt is over 32 MB, the most X takes.",
    );
  });
});

describe("the rules, sizes and saved files as they cross the socket", () => {
  it("reads a provider's rules, dropping kinds without a positive size", () => {
    expect(normalizeAttachmentRules({ agent: "A", kinds: { image: 5, pdf: 0, text: "9", other: 4 } })).toEqual({
      agent: "A",
      kinds: { image: 5 },
    });
    expect(normalizeAttachmentRules({ agent: "", kinds: {} })).toBeNull();
    expect(normalizeAttachmentRules(null)).toBeNull();
  });

  it("carries the rules in a chat's control state, and leaves them out when malformed", () => {
    const state = {
      controls: { models: [], efforts: [], modes: [] },
      settings: { role: "r", model: "m", effort: "e", mode: "d" },
    };
    expect(normalizeControlState({ ...state, attachments: RULES })?.attachments).toEqual(RULES);
    expect(normalizeControlState({ ...state, attachments: { agent: 3 } })?.attachments).toBeUndefined();
  });

  it("says a size as KB or MB", () => {
    expect(formatBytes(512)).toBe("512 bytes");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3.75 * 1024 * 1024)).toBe("3.8 MB");
  });

  it("saves only a kind some provider reads, within the most any takes", () => {
    expect(savable("image", FEATRA_FILE_MAX_BYTES)).toBe(true);
    expect(savable("text", FEATRA_FILE_MAX_BYTES + 1)).toBe(false);
    expect(savable("other", 1)).toBe(false);
  });

  it("reads the desktop's saved files, leaving out any that isn't one", () => {
    const saved = [
      { name: "a.png", kind: "image", bytes: 3, path: "/d/a.png" },
      { name: "b.exe", kind: "other", bytes: 3, path: null },
      { name: "c", kind: "other", bytes: 0, path: "", failed: true },
      { name: "d", kind: "video", bytes: 1, path: "/d/d" },
      { kind: "text", bytes: 1, path: "/d/e" },
    ];
    expect(readAttachedFiles(saved)).toEqual([
      { name: "a.png", kind: "image", bytes: 3, path: "/d/a.png" },
      { name: "b.exe", kind: "other", bytes: 3, path: null },
      { name: "c", kind: "other", bytes: 0, path: null, failed: true },
    ]);
    expect(readAttachedFiles("x")).toEqual([]);
  });

  it("names a saved file by its last part, without characters a file system refuses", () => {
    expect(safeFileName("C:\\Users\\me\\Pictures\\shot.png")).toBe("shot.png");
    expect(safeFileName("/home/me/a<b>:c?.txt")).toBe("abc.txt");
    expect(safeFileName(" ..hidden. ")).toBe("hidden");
    expect(safeFileName("bad\u0001name")).toBe("badname");
    expect(safeFileName("...")).toBe("file");
    expect(safeFileName("x".repeat(300))).toHaveLength(200);
  });

  it("keeps a name Windows reserves for a device from being one, whatever its case or extension", () => {
    for (const name of ["CON", "nul", "aux.txt", "Com1.log", "LPT9", "prn .md", "com¹.txt"])
      expect(safeFileName(name)).toBe(`_${name}`);
    for (const name of ["console.txt", "auxiliary", "com10", "my-nul.txt", "lpt.md"])
      expect(safeFileName(name)).toBe(name);
  });

  it("drops format characters, so a right-to-left override can't disguise a name", () => {
    expect(safeFileName("invoice‮txt.exe")).toBe("invoicetxt.exe");
    expect(safeFileName("a​b⁦c﻿.md")).toBe("abc.md");
    expect(safeFileName("‮")).toBe("file");
  });

  it("reads the size an image must fit to go as one, leaving it out when malformed", () => {
    const fit = { maxSide: 2000, maxBytes: 3_750_000 };
    expect(normalizeAttachmentRules({ agent: "A", kinds: {}, image: fit })).toEqual({
      agent: "A",
      kinds: {},
      image: fit,
    });
    expect(normalizeAttachmentRules({ agent: "A", kinds: {}, image: { maxSide: 0, maxBytes: 1 } })).toEqual({
      agent: "A",
      kinds: {},
    });
  });
});

describe("the attachments block: what the agent is told of the files (AC3)", () => {
  const files = [
    { name: "shot.png", path: "/data/attachments/1/shot.png", kind: "image" as const, attached: true },
    { name: "log.txt", path: "/data/attachments/2/log.txt", kind: "text" as const, attached: false },
  ];

  it("names each file, its path and whether it went as an image, after a header saying to read the rest", () => {
    const block = attachmentsBlock(files);
    expect(block.startsWith(`${ATTACHMENTS_BLOCK_HEADER}\n\n\`\`\`json\n`)).toBe(true);
    expect(block).toContain('"path": "/data/attachments/2/log.txt"');
    expect(block).toContain('"attached": false');
  });

  it("reads back as the files the thread shows, and the text after it", () => {
    const read = readAttachmentsBlock(`${attachmentsBlock(files)}\n\nmore`);
    expect(read?.attachments).toEqual(files.map(({ name, path, kind }) => ({ name, path, kind })));
    expect(read?.rest.trim()).toBe("more");
    expect(readAttachmentsBlock("Just text.")).toBeNull();
  });

  it("refuses a malformed list", () => {
    expect(readSentAttachments([{ name: "a", path: "/a", kind: "video" }])).toBeNull();
    expect(readSentAttachments([{ name: "a", path: "", kind: "text" }])).toBeNull();
    expect(readSentAttachments([{ name: "", path: "/d/a.txt", kind: "text" }])).toEqual([
      { name: "a.txt", path: "/d/a.txt", kind: "text" },
    ]);
  });
});

describe("chat.send's params and the user event carry the files (AC3, AC4)", () => {
  it("takes the files' paths, which may go without text", () => {
    expect(chatSendParams({ id: "c1", text: "", attachments: ["/d/a.png"] })).toEqual({
      id: "c1",
      text: "",
      attachments: ["/d/a.png"],
    });
    expect(chatSendParams({ id: "c1", text: "", attachments: [] })).toBeNull();
    expect(chatSendParams({ id: "c1", text: "hi", attachments: [3] })).toBeNull();
    expect(chatSendParams({ id: "c1", text: "hi", attachments: [""] })).toBeNull();
    const many = Array.from({ length: ATTACHMENT_LIMITS.count + 1 }, (_, i) => `/d/${String(i)}`);
    expect(chatSendParams({ id: "c1", text: "hi", attachments: many })).toBeNull();
  });

  it("keeps a user message's files, and drops a malformed list", () => {
    const attachments = [{ name: "a.png", path: "/d/a.png", kind: "image" }];
    expect(normalizeChatEvent({ type: "user", text: "", attachments })).toEqual({
      type: "user",
      text: "",
      attachments,
    });
    expect(normalizeChatEvent({ type: "user", text: "hi", attachments: [{ path: 3 }] })).toEqual({
      type: "user",
      text: "hi",
    });
  });
});
