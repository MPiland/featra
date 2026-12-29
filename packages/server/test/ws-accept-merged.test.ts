/**
 * BUG-135's journey over the real socket and the real services, on a real repository and bare remote: someone merges a
 * story's PR on GitHub before the user accepted it, and no folder has its feature's branch. The open card offers Accept
 * all the same; the check had failed, so the user then marks the story done anyway. Only GitHub (`gh`) and the clock are
 * stood in for.
 */
import { describe, expect, it } from "vitest";
import { evidenceState } from "@featra/work-format";
import { mergedOnGithub, onFeature, verified, withWindow } from "./ws-merged-world.ts";

describe("BUG-135: a story merged on GitHub before the user accepted it, over the socket", () => {
  it("is accepted from its card, then marked done by the user as its check failed", async () => {
    await withWindow(async ({ call, openCard, shows }) => {
      await openCard();
      await mergedOnGithub();
      const merged = await shows((v) => v.merged === true && v.acceptOnBranch === true);
      expect(merged).toMatchObject({ status: "Acceptance", awaiting: true, readOnly: expect.any(String) });
      expect(merged.gaps.map((g) => g.action)).toContain("accept");

      expect(await call("story.accept")).toMatchObject({ ok: true });
      const accepted = await shows((v) => v.gaps.some((g) => g.action === "mark-done"));
      expect(accepted.status).toBe("Acceptance");
      expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });

      expect(await call("story.markDone")).toMatchObject({ ok: true, result: null });
      const done = await shows((v) => v.status === "Done");
      expect(verified(done)).toBe(false);
      expect(onFeature().status).toBe("Done");
    });
  });
});
