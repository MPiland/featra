/**
 * STORY-97 re-review: where a hand-in's files land, and what an undo leaves. The real disk in a folder of the test's
 * own; only the platform's link resolution is faked where a test says, as this machine may not make links (the link
 * tests in knowledge-hand-in-rules make real ones where it can).
 */
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HAND_IN_ERRORS } from "../src/knowledge-hand-in.ts";
import { writeAllOrNone, type PlannedWrite } from "../src/knowledge-write.ts";
import { nodeLogFs } from "../src/log-writer.ts";

let top: string;
let root: string;
beforeEach(async () => {
  top = await realpath(await mkdtemp(join(tmpdir(), "featra-kw-")));
  root = join(top, "project");
  await writeFile(join(top, "outside.md"), "Not the project's.\n");
  await mkdir(root);
  await writeFile(join(root, "CLAUDE.md"), "# Instructions\n");
});
afterEach(() => rm(top, { recursive: true, force: true }));

const write = (name: string, text: string, base: string | null = null): PlannedWrite => ({
  name,
  path: join(root, name),
  text,
  base,
});
/** Link resolution as a committed link has it: `from` (in the project) points at `to`. */
const linked = (from: string, to: string) => async (path: string) => (path === join(root, from) ? to : realpath(path));

describe("a write through a link", () => {
  it("is refused when the link points at CLAUDE.md, which is left as it was", async () => {
    const real = linked("NOTES.md", join(root, "CLAUDE.md"));
    await expect(
      writeAllOrNone(
        nodeLogFs,
        root,
        [write("NOTES.md", "- **Lane** — One writer.\n", "# Instructions\n")],
        HAND_IN_ERRORS,
        real,
      ),
    ).rejects.toThrow(HAND_IN_ERRORS.outside("NOTES.md"));
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("# Instructions\n");
  });

  it("is refused when the link points outside the project, which is left as it was", async () => {
    const real = linked("NOTES.md", join(top, "outside.md"));
    await expect(
      writeAllOrNone(
        nodeLogFs,
        root,
        [write("NOTES.md", "- **Lane** — One writer.\n", "Not the project's.\n")],
        HAND_IN_ERRORS,
        real,
      ),
    ).rejects.toThrow(HAND_IN_ERRORS.outside("NOTES.md"));
    expect(await readFile(join(top, "outside.md"), "utf8")).toBe("Not the project's.\n");
  });

  it("is refused, with nothing written, even when another file of the hand-in is fine", async () => {
    const real = linked("decisions.md", join(root, "CLAUDE.md"));
    const writes = [write("NOTES.md", "- **Lane** — One writer.\n"), write("decisions.md", "x\n", "# Instructions\n")];
    await expect(writeAllOrNone(nodeLogFs, root, writes, HAND_IN_ERRORS, real)).rejects.toThrow(
      HAND_IN_ERRORS.outside("decisions.md"),
    );
    expect(await readdir(root)).toEqual(["CLAUDE.md"]);
  });
});

describe("an undo", () => {
  it("takes away the folders the hand-in made for a new ADR", async () => {
    const adr = write("docs/adr/0001-use-a-lane.md", "# 1. Use a lane\n");
    const undo = await writeAllOrNone(nodeLogFs, root, [adr], HAND_IN_ERRORS);
    expect(await readFile(adr.path, "utf8")).toBe("# 1. Use a lane\n");
    await undo();
    expect(await readdir(root)).toEqual(["CLAUDE.md"]);
  });

  it("leaves a folder that was there before, and one with a file of the user's in it", async () => {
    await mkdir(join(root, "docs"));
    const adr = write("docs/adr/0001-use-a-lane.md", "# 1. Use a lane\n");
    const undo = await writeAllOrNone(nodeLogFs, root, [adr], HAND_IN_ERRORS);
    await writeFile(join(root, "docs", "adr", "notes.txt"), "The user's.\n");
    await undo();
    expect(await readdir(join(root, "docs", "adr"))).toEqual(["notes.txt"]);
  });
});
