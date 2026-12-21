/**
 * BUG-32: a settings write that fails. Real stores against temporary folders; only the platform's rename is faked, and
 * it refuses every try with EPERM, as Windows does while another program holds the file past the store's retries.
 * The host answers with what is stored and why, applies nothing, and leaves the file as it was.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS, SAVE_FAILED_REASONS, type AppSettings } from "@featra/client/bridge";
import { saveFailedReason } from "../src/save-failed.ts";
import { createSettingsStore, saveAppSettings, writeProjectValue } from "../src/settings-store.ts";

let userData: string;
let project: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "featra-settings-"));
  project = await mkdtemp(join(tmpdir(), "featra-project-"));
  await mkdir(join(project, ".featra"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
  await rm(project, { recursive: true, force: true });
});

/** A rename Windows refuses every time; no pause between the store's tries. */
const refused = {
  rename: async () => {
    throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  },
  pause: async () => {},
};

describe("BUG-32: a failed save answers with what is stored and why", () => {
  it("app settings: the store keeps the saved file, the change isn't applied, and the answer says why", async () => {
    const saved: AppSettings = { ...DEFAULT_APP_SETTINGS, closeButton: "tray" };
    await createSettingsStore(userData).save(saved);
    const applied: AppSettings[] = [];
    const logged: string[] = [];
    const next = { ...saved, closeButton: "quit" as const };
    const answer = await saveAppSettings(
      createSettingsStore(userData, refused),
      () => saved,
      next,
      (s) => applied.push(s),
      (line) => logged.push(line),
    );
    expect(answer).toEqual({ app: saved, error: SAVE_FAILED_REASONS.busy });
    expect(applied).toEqual([]);
    // The page gets a short reason; the log keeps the full error, for Help > Troubleshooting.
    expect(logged).toEqual(["App settings not saved: EPERM: operation not permitted, rename"]);
    expect(await createSettingsStore(userData).load()).toEqual(saved);
  });

  it("app settings: a save that works is applied, and answers with what it stored", async () => {
    const applied: AppSettings[] = [];
    const next = { ...DEFAULT_APP_SETTINGS, notifications: false };
    const answer = await saveAppSettings(
      createSettingsStore(userData),
      () => DEFAULT_APP_SETTINGS,
      next,
      (s) => applied.push(s),
      () => {},
    );
    expect(answer).toEqual({ app: next, error: null });
    expect(applied).toEqual([next]);
    expect(await createSettingsStore(userData).load()).toEqual(next);
  });

  it("a project override: the config file is left as it was, and the answer has the stored values and why", async () => {
    const before = "version: 1\nworktrees: false\n";
    await writeFile(join(project, ".featra", "config.yaml"), before);
    const logged: string[] = [];
    const answer = await writeProjectValue(project, "progress", "tasks", userData, {
      io: refused,
      log: (line) => logged.push(line),
    });
    expect(answer).toEqual({
      dir: project,
      overrides: { worktrees: false },
      error: null,
      saveError: SAVE_FAILED_REASONS.busy,
    });
    expect(logged).toEqual([`Project setting not saved (${project}): EPERM: operation not permitted, rename`]);
    expect(await readFile(join(project, ".featra", "config.yaml"), "utf8")).toBe(before);
  });
});

/** A file error as Node gives it: the code, and a message naming the user's folder. */
const err = (code: string) =>
  Object.assign(new Error(`${code}: failed, open 'C:\\Users\\me\\AppData\\settings.json'`), { code });

describe("BUG-32: why a save failed, in words the page can show", () => {
  it.each([
    ["EPERM", SAVE_FAILED_REASONS.busy],
    ["EBUSY", SAVE_FAILED_REASONS.busy],
    ["EACCES", SAVE_FAILED_REASONS.denied],
    ["EROFS", SAVE_FAILED_REASONS.denied],
    ["ENOSPC", SAVE_FAILED_REASONS.full],
    ["EISDIR", SAVE_FAILED_REASONS.other],
  ])("%s: a short reason with no path in it", (code, reason) => {
    expect(saveFailedReason(err(code))).toBe(reason);
  });

  it("an error with no code, or not an error at all, is still a short reason", () => {
    expect(saveFailedReason(new Error("C:\\Users\\me broke"))).toBe(SAVE_FAILED_REASONS.other);
    expect(saveFailedReason("nope")).toBe(SAVE_FAILED_REASONS.other);
  });
});
