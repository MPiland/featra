/** BUG-106: a draft whose deletion stops halfway. Real files; another program acts right as one of them is deleted. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type * as FsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDraft } from "../src/draft-restore.ts";

/** What another program does once `file` is deleted. */
const other = vi.hoisted(() => ({ file: "", act: async () => {} }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof FsPromises>();
  const rmThen: typeof real.rm = async (path, options) => {
    await real.rm(path, options);
    if (path === other.file) await other.act();
  };
  return { ...real, rm: rmThen };
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "featra-draft-"));
});
afterEach(async () => {
  other.file = "";
  await rm(dir, { recursive: true, force: true });
});

describe("a draft whose deletion stops halfway", () => {
  it("puts back what it deleted, but not over a card another program has written since", async () => {
    const files = ["one.md", "two.md", "missing.md"].map((path) => ({
      path,
      file: join(dir, path),
      bytes: Buffer.from(`${path} as it was`),
    }));
    const [one, two] = files.map((f) => f.file) as [string, string];
    for (const { file, bytes } of files.slice(0, 2)) await writeFile(file, bytes);
    other.file = two;
    other.act = () => writeFile(two, "theirs");

    const failed = await deleteDraft(files, writeFile);
    expect(failed).toEqual({ errs: [expect.objectContaining({ code: "ENOENT" })], unrestored: [] });
    expect(await readFile(one, "utf8")).toBe("one.md as it was");
    expect(await readFile(two, "utf8")).toBe("theirs");
  });
});
