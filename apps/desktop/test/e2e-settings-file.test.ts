import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeAppSettings } from "@featra/client/bridge";
import { expect as pw } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSettings, settingsFile } from "../e2e/settings-file.ts";
import { createSettingsStore } from "../src/settings-store.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "featra-settings-file-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("BUG-10: settings.spec reads the settings file as the app saves it", () => {
  it("a poll that starts before a fresh profile's first save waits for it", async () => {
    let firstRead!: () => void;
    const read = new Promise<void>((resolve) => (firstRead = resolve));
    // Playwright's own expect.poll, as the e2e spec uses it; the app's own store saves once the poll has looked.
    const polled = pw
      .poll(async () => {
        try {
          return (await readSettings(dir)).theme;
        } finally {
          firstRead();
        }
      })
      .toBe("dark");
    const saved = read.then(() => createSettingsStore(dir).save(normalizeAppSettings({ theme: "dark" })));
    // Both end before the folder is removed, whichever fails.
    await Promise.allSettled([polled, saved]);
    await saved;
    await expect(polled).resolves.toBeUndefined();
  });

  it("reads a missing file as no settings, and still throws on a file it can't read", async () => {
    expect(await readSettings(dir)).toEqual({});
    await mkdir(settingsFile(dir));
    await expect(readSettings(dir)).rejects.toMatchObject({ code: "EISDIR" });
  });
});
