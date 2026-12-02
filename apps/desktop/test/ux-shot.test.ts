import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { inDark, missingDarkTwins, screensMissingDark } from "../e2e/ux-shot.ts";

// STORY-80 AC5 (PR #107 review): every screen for the design review has its dark twin, or the run fails.

/** A page that reports the theme it was in and records how the helper changes it; Playwright itself is faked. */
function fakePage(was: { dark: boolean; pinned: string | null }) {
  const schemes: string[] = [];
  const evaluated: unknown[] = [];
  let first = true;
  const page = {
    evaluate: async (_fn: unknown, arg?: unknown) => {
      if (first) {
        first = false;
        return was;
      }
      evaluated.push(arg);
      return undefined;
    },
    emulateMedia: async ({ colorScheme }: { colorScheme: string }) => {
      schemes.push(colorScheme);
    },
    waitForFunction: async () => undefined,
  };
  return { page: page as unknown as Page, schemes, evaluated };
}

/** A capture that fails, as one does when the window closes under it. */
const windowClosed = async () => {
  throw new Error("The window closed.");
};

describe("AC5: the dark theme's screens", () => {
  it("fails when the dark screen can't be taken, and puts the theme back first", async () => {
    const { page, schemes, evaluated } = fakePage({ dark: false, pinned: "light" });
    await expect(inDark(page, windowClosed)).rejects.toThrow("The window closed.");
    expect(schemes).toEqual(["dark", "light"]);
    expect(evaluated.at(-1)).toBe("light");
  });

  it("takes the dark screen with the theme switched, then switches it back", async () => {
    const { page, schemes } = fakePage({ dark: false, pinned: null });
    const seen: string[] = [];
    await inDark(page, async () => {
      seen.push(schemes.at(-1)!);
    });
    expect(seen).toEqual(["dark"]);
    expect(schemes).toEqual(["dark", "light"]);
  });

  it("names each light screen saved without its dark twin", () => {
    expect(
      missingDarkTwins([
        "feat21-page-review.png",
        "feat21-page-review-dark.png",
        "feat21-settings-roles.png",
        "notes.txt",
      ]),
    ).toEqual(["feat21-settings-roles.png"]);
  });

  it("reads a run's screens folder, and finds nothing missing in one that holds none", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ux-shot-"));
    try {
      expect(await screensMissingDark(join(dir, "none"))).toEqual([]);
      await writeFile(join(dir, "a.png"), "");
      await writeFile(join(dir, "a-dark.png"), "");
      await writeFile(join(dir, "b.png"), "");
      expect(await screensMissingDark(dir)).toEqual(["b.png"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
