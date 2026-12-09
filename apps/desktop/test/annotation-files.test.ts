/**
 * STORY-76: the screenshots Send saves (annotation-files.ts, ADR 0049). Real files in a temp data folder; the list is
 * the real main-process one (annotations.ts). Only the clock is given.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Annotation } from "@featra/client/annotate";
import {
  ATTACHMENTS_KEEP_MS,
  saveScreenshots,
  screenshotName,
  sweepAttachments,
  takeAnnotations,
  takenIds,
} from "../src/annotation-files.ts";
import { createAnnotations, type Captured } from "../src/annotations.ts";

const png = (text: string) => `data:image/png;base64,${Buffer.from(text).toString("base64")}`;
const captured = (screenshot: string | null): Captured => ({
  kind: "elements",
  elements: [{ selector: "#save", tag: "button", role: null, box: null, snippet: "<button>", styles: {} }],
  region: null,
  url: "http://localhost:5173/",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot,
  consoleErrors: [],
  source: null,
});
const annotation = (screenshot: string | null): Annotation => ({ id: "a1", comment: "", ...captured(screenshot) });
const NOW = Date.UTC(2026, 10, 28);

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-attach-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("Send's screenshots", () => {
  it("are saved in order into one new folder under the attachments, named as the draft numbers them", async () => {
    const files = await saveScreenshots(dataDir, [annotation(png("one")), annotation(png("two"))], NOW, () => {});
    expect(files.map((f) => f?.split(/[\\/]/).pop())).toEqual([screenshotName(1), screenshotName(2)]);
    expect(new Set(files.map((f) => join(f!, "..")))).toHaveProperty("size", 1);
    expect(files[0]!.startsWith(join(dataDir, "attachments"))).toBe(true);
    expect(await readFile(files[0]!, "utf8")).toBe("one");
    expect(await readFile(files[1]!, "utf8")).toBe("two");
  });

  it("give null for an annotation without a screenshot, or one that isn't a PNG, and keep the others' numbers", async () => {
    const files = await saveScreenshots(
      dataDir,
      [annotation(null), annotation("data:image/jpeg;base64,AAAA"), annotation(png("three"))],
      NOW,
      () => {},
    );
    expect(files[0]).toBeNull();
    expect(files[1]).toBeNull();
    expect(files[2]?.split(/[\\/]/).pop()).toBe(screenshotName(3));
  });

  it("are numbered on from `first`, for a Send into a draft that already holds annotations", async () => {
    const files = await saveScreenshots(dataDir, [annotation(png("three")), annotation(png("four"))], NOW, () => {}, 3);
    expect(files.map((f) => f?.split(/[\\/]/).pop())).toEqual([screenshotName(3), screenshotName(4)]);
  });

  it("make no folder when no annotation has a screenshot", async () => {
    expect(await saveScreenshots(dataDir, [annotation(null)], NOW, () => {})).toEqual([null]);
    expect(await readdir(join(dataDir, "attachments")).catch(() => [])).toEqual([]);
  });

  it("log and give nulls when the folder can't be made", async () => {
    const logged: string[] = [];
    // A file where the data folder should be.
    await rm(dataDir, { recursive: true, force: true });
    await writeFile(dataDir, "not a folder");
    try {
      expect(await saveScreenshots(dataDir, [annotation(png("x"))], NOW, (m) => logged.push(m))).toEqual([null]);
      expect(logged).toHaveLength(1);
    } finally {
      await rm(dataDir, { force: true });
    }
  });
});

describe("the sweep", () => {
  it("removes Send folders older than the keep window and keeps newer ones", async () => {
    const base = join(dataDir, "attachments");
    await mkdir(join(base, "old"), { recursive: true });
    await mkdir(join(base, "new"), { recursive: true });
    const old = new Date(NOW - ATTACHMENTS_KEEP_MS - 1000);
    await utimes(join(base, "old"), old, old);
    const recent = new Date(NOW - 1000);
    await utimes(join(base, "new"), recent, recent);
    await sweepAttachments(base, NOW);
    expect(await readdir(base)).toEqual(["new"]);
  });

  it("does nothing when there is no attachments folder yet", async () => {
    await expect(sweepAttachments(join(dataDir, "attachments"), NOW)).resolves.toBeUndefined();
  });
});

describe("taking a pane's annotations", () => {
  it("empties the pane's list and hands over what it held, with the screenshots' files", async () => {
    const annotations = createAnnotations(() => {});
    annotations.add(captured(png("shot")), []);
    annotations.add(captured(null), []);
    const taken = await takeAnnotations(annotations, dataDir, NOW, () => {});
    expect(taken.list.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(taken.files[0]?.split(/[\\/]/).pop()).toBe(screenshotName(1));
    expect(taken.files[1]).toBeNull();
    expect(annotations.state().list).toEqual([]);
  });

  it("takes only the ones named, numbered on from the first given, and leaves the rest (STORY-96)", async () => {
    const annotations = createAnnotations(() => {});
    annotations.add(captured(png("one")), []);
    annotations.add(captured(png("two")), []);
    const taken = await takeAnnotations(annotations, dataDir, NOW, () => {}, 4, undefined, ["a2"]);
    expect(taken.list.map((a) => a.id)).toEqual(["a2"]);
    expect(taken.files[0]?.split(/[\\/]/).pop()).toBe(screenshotName(4));
    expect(annotations.state().list.map((a) => a.id)).toEqual(["a1"]);
  });

  it("takes none, not all, when the window names them as anything but a list", async () => {
    const annotations = createAnnotations(() => {});
    annotations.add(captured(png("one")), []);
    expect([takenIds(undefined), takenIds(["a1", 2]), takenIds("a1"), takenIds({ 0: "a1" }), takenIds(null)]).toEqual([
      undefined,
      ["a1"],
      [],
      [],
      [],
    ]);
    const taken = await takeAnnotations(annotations, dataDir, NOW, () => {}, 1, undefined, takenIds("a1"));
    expect(taken.list).toEqual([]);
    expect(annotations.state().list.map((a) => a.id)).toEqual(["a1"]);
  });

  it("gives nothing, and saves nothing, for an empty list or a pane that is gone", async () => {
    expect(
      await takeAnnotations(
        createAnnotations(() => {}),
        dataDir,
        NOW,
        () => {},
      ),
    ).toEqual({ list: [], files: [] });
    expect(await takeAnnotations(null, dataDir, NOW, () => {})).toEqual({ list: [], files: [] });
    expect(await readdir(dataDir)).toEqual([]);
  });
});

/** Stands in for the PNG codec: the marked shot names what it was given. */
const mark = (shot: Buffer, n: number, dpr: number) => Buffer.from(`${shot.toString()}+marker ${n} at ${dpr}x`);

describe("each screenshot's marker", () => {
  it("is drawn in as it is saved, numbered as the draft numbers it, at the page's pixel ratio", async () => {
    const two = { ...annotation(png("two")), viewport: { width: 800, height: 600, dpr: 2, device: null } };
    const files = await saveScreenshots(dataDir, [annotation(png("one")), two], NOW, () => {}, 4, mark);
    expect(await readFile(files[0]!, "utf8")).toBe("one+marker 4 at 1x");
    expect(await readFile(files[1]!, "utf8")).toBe("two+marker 5 at 2x");
  });

  it("is in the screenshot the window is handed back, the same as the file", async () => {
    const annotations = createAnnotations(() => {});
    annotations.add(captured(png("shot")), []);
    annotations.add(captured(null), []);
    const taken = await takeAnnotations(annotations, dataDir, NOW, () => {}, 2, mark);
    expect(taken.list.map((a) => a.screenshot)).toEqual([png("shot+marker 2 at 1x"), null]);
    expect(await readFile(taken.files[0]!, "utf8")).toBe("shot+marker 2 at 1x");
  });
});
