/**
 * BUG-136's journey over the real socket and the real services, on a real repository and bare remote: someone merges a
 * story's PR on GitHub while its folder is locked, so the folder stays. The user accepts the story from its card and
 * marks it done anyway, as its check failed, then removes the folder: the story stays Done. Only GitHub (`gh`) and the
 * clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { evidenceState } from "@featra/work-format";
import { lockFolder, mergedOnGithub, onFeature, removeFolder, verified, withWindow } from "./ws-merged-world.ts";

describe("BUG-136: a merged story accepted while its folder is still there, over the socket", () => {
  it("stays accepted and Done once the user removes the folder", async () => {
    await withWindow(async ({ call, openCard, shows }) => {
      await openCard();
      lockFolder();
      await mergedOnGithub();
      const merged = await shows((v) => v.merged === true);
      expect(merged).toMatchObject({ status: "Acceptance", awaiting: true, readOnly: null });

      expect(await call("story.accept")).toMatchObject({ ok: true });
      expect(evidenceState(onFeature()).accepted).toBe(true);
      await shows((v) => v.gaps.some((g) => g.action === "mark-done"));
      expect(await call("story.markDone")).toMatchObject({ ok: true, result: null });
      expect(onFeature().status).toBe("Done");

      removeFolder();
      const after = await shows((v) => v.readOnly !== null);
      expect(after.status).toBe("Done");
      expect(verified(after)).toBe(false);
      expect(evidenceState(onFeature()).accepted).toBe(true);
    });
  });
});
