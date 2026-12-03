/**
 * STORY-84 (ADR 0058): a batch of attached files saved for Send, in a temp data folder. An image larger than the chat's
 * agent takes also gets a copy scaled down to fit, in `scaled/` beside it, with the original kept as it was; a bad
 * request is refused on its own; and the week-old folders are swept once a batch. Only the image codec is a stand-in.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_ATTACHMENTS } from "@featra/server/claude-input";
import { SCALED_DIR } from "@featra/work-format/image-fit";
import * as annotationFiles from "../src/annotation-files.ts";
import { readAttachRequests, saveAttachments } from "../src/attachment-save.ts";
import { encodingOf, fakeImageCodec, pngOf } from "./fake-image-codec.ts";

vi.mock("../src/annotation-files.ts", async (original) => {
  const real = await original<typeof annotationFiles>();
  return { ...real, sweepAttachments: vi.fn<typeof real.sweepAttachments>(real.sweepAttachments) };
});

const NOW = Date.UTC(2026, 11, 2);
const shrink = { fit: CLAUDE_ATTACHMENTS.image!, codec: fakeImageCodec() };
const quiet = () => {};
const data = (name: string) => ({ name, data: Buffer.from(name) });

let dataDir: string;
let picked: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-data-"));
  picked = await mkdtemp(join(tmpdir(), "featra-picked-"));
  vi.mocked(annotationFiles.sweepAttachments).mockClear();
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(picked, { recursive: true, force: true });
});

const scaledOf = (path: string) => join(dirname(path), SCALED_DIR, "big.png");

describe("saveAttachments: an image larger than the agent takes", () => {
  it("saves the original as it is and, beside it, a copy scaled down to fit, picked or pasted", async () => {
    const big = pngOf(4000, 3000);
    const source = join(picked, "big.png");
    await writeFile(source, big);
    const saved = await saveAttachments(
      dataDir,
      [
        { name: "big.png", path: source },
        { name: "big.png", data: new Uint8Array(big) },
      ],
      NOW,
      quiet,
      shrink,
    );
    for (const file of saved) {
      expect(file).toMatchObject({ name: "big.png", kind: "image", bytes: big.length });
      expect(await readFile(file.path!)).toEqual(big);
      expect(encodingOf(await readFile(scaledOf(file.path!)))).toBe("png 2000x1500");
    }
  });

  it("makes no copy of an image that fits, or when the chat's agent takes no images", async () => {
    const [fits] = await saveAttachments(dataDir, [{ name: "big.png", data: pngOf(2000, 2000) }], NOW, quiet, shrink);
    expect(await readdir(dirname(fits!.path!))).toEqual(["big.png"]);
    const [none] = await saveAttachments(dataDir, [{ name: "big.png", data: pngOf(4000, 3000) }], NOW, quiet);
    expect(await readdir(dirname(none!.path!))).toEqual(["big.png"]);
  });
});

describe("saveAttachments: a batch", () => {
  it("refuses a bad request on its own and saves the rest", async () => {
    const logged: string[] = [];
    const requests = readAttachRequests([
      { name: "a.md", path: "relative/a.md" },
      { name: "b.md", data: Buffer.from("b") },
    ]);
    const saved = await saveAttachments(dataDir, requests!, NOW, (m) => logged.push(m));
    expect(saved.map(({ name, path, failed }) => ({ name, saved: path !== null, failed }))).toEqual([
      { name: "a.md", saved: false, failed: true },
      { name: "b.md", saved: true, failed: undefined },
    ]);
    expect(logged).toEqual(["Can't attach a.md: Error: Not a file to attach (no path, bytes or size)"]);
  });

  it("sweeps the week-old folders once for the batch, not once a file", async () => {
    await saveAttachments(dataDir, [data("a.md"), data("b.md"), data("c.md")], NOW, quiet);
    expect(annotationFiles.sweepAttachments).toHaveBeenCalledTimes(1);
    expect(annotationFiles.sweepAttachments).toHaveBeenCalledWith(join(dataDir, "attachments"), NOW);
  });
});
