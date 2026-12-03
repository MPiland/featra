/**
 * STORY-84: the files of a message read for the agent, from a real attachments folder. An image larger than the agent
 * takes goes as the copy the desktop scaled down to fit, named by the original's path (ADR 0058); only the images that
 * go are read whole; a file the sweep removed is refused by its name; and each file's folder is marked as used.
 */
import { mkdir, open, realpath, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import { readAttachmentsBlock } from "@featra/work-format/attachment-block";
import { SCALED_DIR } from "@featra/work-format/image-fit";
import { filesBlock, readFiles } from "../src/chat-files.ts";
import { attachmentsDir } from "../src/chat-images.ts";
import { CLAUDE_ATTACHMENTS, CLAUDE_IMAGES } from "../src/claude-input.ts";
import { pngFile } from "./png-file.ts";
import { tempFolder } from "./temp-folder.ts";

let data: Awaited<ReturnType<typeof tempFolder>>;

beforeEach(async () => {
  data = await tempFolder();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await data.dispose();
});

/** Saves `bytes` as the desktop does: `name` in a folder of its own under the attachments; its real path. */
async function saved(folder: string, name: string, bytes: Buffer): Promise<string> {
  const dir = join(attachmentsDir(data.dir), folder);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), bytes);
  return realpath(join(dir, name));
}

describe("readFiles: an attached image too large for the agent", () => {
  it("sends the copy scaled down to fit, named by the original's path, and the block says it went", async () => {
    const big = pngFile(CLAUDE_IMAGES.maxSide + 1000, 600, "original");
    const scaled = pngFile(CLAUDE_IMAGES.maxSide, 400, "scaled");
    const path = await saved("f1", "big.png", big);
    await saved(join("f1", SCALED_DIR), "big.png", scaled);
    const [file] = await readFiles(data.dir, [path], CLAUDE_ATTACHMENTS, CLAUDE_IMAGES);
    expect(file).toEqual({
      name: "big.png",
      path,
      kind: "image",
      bytes: big.length,
      image: {
        name: "big.png",
        path,
        mime: "image/png",
        bytes: scaled.length,
        width: CLAUDE_IMAGES.maxSide,
        height: 400,
        data: scaled.toString("base64"),
      },
    });
    const block = filesBlock([file!])!;
    expect(readAttachmentsBlock(block)?.attachments).toEqual([{ name: "big.png", path, kind: "image" }]);
    expect(block).toContain(`"path": ${JSON.stringify(path)},\n      "kind": "image",\n      "attached": true`);
  });

  it("sends it by path alone when it has no scaled copy, or the agent takes no images", async () => {
    const path = await saved("f1", "wide.png", pngFile(CLAUDE_IMAGES.maxSide + 1, 10));
    const small = await saved("f2", "small.png", pngFile(10, 10));
    const files = await readFiles(data.dir, [path, small], CLAUDE_ATTACHMENTS, CLAUDE_IMAGES);
    expect(files.map((f) => Boolean(f.image?.data))).toEqual([false, true]);
    const none = await readFiles(data.dir, [path, small], CLAUDE_ATTACHMENTS, undefined);
    expect(none.map((f) => f.image)).toEqual([null, null]);
  });

  it("reads whole only the images that go, sizing the rest from their start", async () => {
    const goes = await saved("f1", "a.png", pngFile(10, 10));
    const over = await saved("f2", "b.png", pngFile(10, 10, "x".repeat(CLAUDE_IMAGES.maxBytes)));
    const text = await saved("f3", "c.md", Buffer.from("notes"));
    const probe = await open(text, "r");
    const readFile = vi.spyOn(Object.getPrototypeOf(probe) as { readFile: () => Promise<Buffer> }, "readFile");
    await probe.close();
    const files = await readFiles(data.dir, [goes, over, text], CLAUDE_ATTACHMENTS, CLAUDE_IMAGES);
    expect(files.map((f) => Boolean(f.image?.data))).toEqual([true, false, false]);
    expect(readFile).toHaveBeenCalledTimes(1);
  });
});

describe("readFiles: the files' folders", () => {
  it("refuses a file the sweep removed, by its name", async () => {
    const path = join(attachmentsDir(data.dir), "gone", "notes.md");
    await mkdir(attachmentsDir(data.dir), { recursive: true });
    await expect(readFiles(data.dir, [path], CLAUDE_ATTACHMENTS, CLAUDE_IMAGES)).rejects.toThrow(
      ATTACHMENT_COPY.gone("notes.md"),
    );
  });

  it("marks each file's folder as used, so the sweep of week-old folders spares it", async () => {
    const path = await saved("f1", "notes.md", Buffer.from("notes"));
    const folder = join(attachmentsDir(data.dir), "f1");
    const weekAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await utimes(folder, weekAgo, weekAgo);
    const before = Date.now() - 1000;
    await readFiles(data.dir, [path], CLAUDE_ATTACHMENTS, CLAUDE_IMAGES);
    expect((await stat(folder)).mtimeMs).toBeGreaterThanOrEqual(before);
  });
});
