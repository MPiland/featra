/**
 * The kept UAT annotations' file (STORY-96, ADR 0065) when the disk says no: a read that fails for a reason other than
 * the file being missing (a lock on Windows) never has the store save over what it couldn't read. Only the platform's
 * file read is faked; the store is the real one, in a real data folder.
 */
import type * as FsPromises from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Scenario } from "@featra/work-format";
import { CLAUDE_IMAGES } from "../src/claude-input.ts";
import { createUatAnnotations, UAT_ANNOTATIONS_FILE } from "../src/uat-annotations.ts";
import { local } from "./chat-images-fixture.ts";

/** The next read of a file named this fails as a locked file does on Windows. */
const locked = vi.hoisted(() => ({ name: null as string | null }));

vi.mock("node:fs/promises", async (actual) => {
  const fs = await actual<typeof FsPromises>();
  return {
    ...fs,
    readFile: ((path: Parameters<typeof fs.readFile>[0], ...rest: unknown[]) => {
      if (locked.name && typeof path === "string" && path.endsWith(locked.name)) {
        locked.name = null;
        return Promise.reject(Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" }));
      }
      return (fs.readFile as (...a: unknown[]) => Promise<unknown>)(path, ...rest);
    }) as typeof fs.readFile,
  };
});

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-uat-store-"));
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

const FAILED: Scenario = {
  title: "Sign in",
  steps: ["Sign in"],
  expected: "Home shows",
  story: "STORY-1",
  result: "failed",
  annotations: [1],
};

it("keeps nothing, and loses nothing, when the file can't be read", async () => {
  const dir = join(dataDir, "project");
  const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
  await store.keep(dir, "FEAT-2", 1, "Sign in", [local(1, null)]);
  locked.name = UAT_ANNOTATIONS_FILE;
  await expect(store.keep(dir, "FEAT-1", 1, "Sign in", [local(1, null)])).rejects.toThrow("EBUSY");
  const kept = await store.failures(dir, "FEAT-2", [FAILED], "lead");
  expect(kept.annotations).toEqual([local(1, null)]);
});
