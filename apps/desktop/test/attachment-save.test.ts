/**
 * STORY-84: the files the composer attaches, saved for Send (attachment-save.ts, ADR 0058). Real files in a temp data
 * folder and a temp "project" the user picks from; only the clock is given. The window's requests are checked as
 * untrusted.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ATTACHMENT_LIMITS } from "@featra/work-format/attachments";
import { FEATRA_FILE_MAX_BYTES } from "@featra/work-format/attachment-files";
import { ATTACHMENTS_KEEP_MS } from "../src/annotation-files.ts";
import { readAttachRequests, saveAttachments } from "../src/attachment-save.ts";

const NOW = Date.UTC(2026, 11, 2);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
const quiet = () => {};

let dataDir: string;
let picked: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-data-"));
  picked = await mkdtemp(join(tmpdir(), "featra-picked-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(picked, { recursive: true, force: true });
});

describe("saveAttachments", () => {
  it("copies a picked file and saves pasted bytes, each into a folder of its own under the attachments", async () => {
    const source = join(picked, "notes.md");
    await writeFile(source, "# Notes\n");
    const saved = await saveAttachments(
      dataDir,
      [
        { name: "notes.md", path: source },
        { name: "Pasted image", data: new Uint8Array(PNG) },
      ],
      NOW,
      quiet,
    );
    expect(saved.map(({ name, kind, bytes }) => ({ name, kind, bytes }))).toEqual([
      { name: "notes.md", kind: "text", bytes: 8 },
      { name: "Pasted image", kind: "image", bytes: PNG.length },
    ]);
    const [text, image] = saved.map((f) => f.path!);
    expect(text!.startsWith(join(dataDir, "attachments"))).toBe(true);
    expect(dirname(text!)).not.toBe(dirname(image!));
    expect(await readFile(text!, "utf8")).toBe("# Notes\n");
    expect(await readFile(image!)).toEqual(PNG);
    // The picked file is copied, never moved or changed.
    expect(await readFile(source, "utf8")).toBe("# Notes\n");
  });

  it("doesn't save a file no provider takes, or one only sized as too large, and says which", async () => {
    const tool = join(picked, "tool.exe");
    await writeFile(tool, EXE);
    const saved = await saveAttachments(
      dataDir,
      [
        { name: "tool.exe", path: tool },
        { name: "huge.png", bytes: FEATRA_FILE_MAX_BYTES + 1, head: new Uint8Array(PNG) },
      ],
      NOW,
      quiet,
    );
    expect(saved).toEqual([
      { name: "tool.exe", kind: "other", bytes: EXE.length, path: null },
      { name: "huge.png", kind: "image", bytes: FEATRA_FILE_MAX_BYTES + 1, path: null },
    ]);
    expect(await readdir(dataDir)).toEqual([]);
  });

  it("gives a file it can't read back as failed, and logs why", async () => {
    const logged: string[] = [];
    const saved = await saveAttachments(
      dataDir,
      [
        { name: "gone.md", path: join(picked, "gone.md") },
        { name: "folder", path: picked },
      ],
      NOW,
      (m) => logged.push(m),
    );
    expect(saved).toEqual([
      { name: "gone.md", kind: "other", bytes: 0, path: null, failed: true },
      { name: "folder", kind: "other", bytes: 0, path: null, failed: true },
    ]);
    expect(logged).toHaveLength(2);
  });

  it("saves under a safe name, and sweeps folders older than a week first", async () => {
    const old = join(dataDir, "attachments", "old");
    await mkdir(old, { recursive: true });
    await writeFile(join(old, "a.png"), PNG);
    const then = new Date(NOW - ATTACHMENTS_KEEP_MS - 1000);
    await utimes(old, then, then);
    const [saved] = await saveAttachments(
      dataDir,
      [{ name: "../../a:b.md", data: new Uint8Array([0x61]) }],
      NOW,
      quiet,
    );
    expect(saved?.path?.startsWith(join(dataDir, "attachments"))).toBe(true);
    expect(saved?.name).toBe("ab.md");
    expect(await readdir(join(dataDir, "attachments"))).not.toContain("old");
  });
});

describe("readAttachRequests: the window's requests, untrusted", () => {
  it("reads a path, pasted bytes and a sized head", () => {
    const head = new Uint8Array(9000);
    const read = readAttachRequests([
      { name: "a.md", path: join(picked, "a.md") },
      { name: "b.png", data: new Uint8Array(PNG) },
      { name: "c.pdf", bytes: 5, head },
    ]);
    expect(read?.map((r) => Object.keys(r).toSorted())).toEqual([
      ["name", "path"],
      ["data", "name"],
      ["bytes", "head", "name"],
    ]);
    // Only the head is kept that sniffing reads.
    expect(read?.[2] && "head" in read[2] ? read[2].head.length : 0).toBeLessThan(head.length);
  });

  it("refuses a list that isn't one, or is longer than a message takes", () => {
    expect(readAttachRequests("a.md")).toBeNull();
    const many = Array.from({ length: ATTACHMENT_LIMITS.count + 1 }, () => ({ name: "a", data: new Uint8Array() }));
    expect(readAttachRequests(many)).toBeNull();
  });

  it("refuses each bad request on its own, with why, and keeps the rest", () => {
    const read = readAttachRequests([
      null,
      { name: "a.md", path: "relative/a.md" },
      { name: 1, data: new Uint8Array() },
      { name: "b", bytes: -1, head: new Uint8Array() },
      { name: "c.png", data: new Uint8Array(PNG) },
    ]);
    expect(read?.map((r) => ("bad" in r ? `${r.name}: ${r.bad}` : r.name))).toEqual([
      "file: not a request",
      "a.md: no path, bytes or size",
      "file: bad name",
      "b: no path, bytes or size",
      "c.png",
    ]);
  });
});
