/**
 * STORY-76: a screenshot sent with a message, read back for the thread (`readImage`, `chat.image`): a PNG from the
 * app's attachments folder, and nothing from anywhere else. Files are real, in a temp data folder.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { attachmentsDir, readImage } from "../src/chat-images.ts";
import { pngFile } from "./png-file.ts";

let dataDir: string;
let folder: string;
const png = (name: string) => join(folder, name);
const one = pngFile(1200, 800, "one");

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-thread-images-"));
  folder = join(attachmentsDir(dataDir), "send-1");
  await mkdir(folder, { recursive: true });
  await writeFile(png("annotation-1.png"), one);
  await writeFile(png("unheaded.png"), "not a png");
  await writeFile(png("notes.txt"), "text");
  await mkdir(png("folder.png"));
  await writeFile(join(dataDir, "outside.png"), pngFile(10, 10, "outside"));
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("a sent screenshot for the thread", () => {
  it("is read as a PNG data URL from the attachments folder", async () => {
    expect(await readImage(dataDir, png("annotation-1.png"))).toBe(`data:image/png;base64,${one.toString("base64")}`);
  });

  it.each([
    ["a file outside the attachments folder", () => join(dataDir, "outside.png")],
    ["a path that climbs out of it", () => join(folder, "..", "..", "outside.png")],
    ["a relative path", () => "send-1/annotation-1.png"],
    ["a file that isn't a PNG", () => png("notes.txt")],
    ["a file without a PNG's header", () => png("unheaded.png")],
    ["a folder", () => png("folder.png")],
    ["a file that isn't there", () => png("annotation-9.png")],
  ])("is null for %s", async (_, path) => {
    expect(await readImage(dataDir, path())).toBeNull();
  });
});
