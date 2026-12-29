/**
 * BUG-133's journey over the real socket and the real services, on a real repository and bare remote: a story in
 * Acceptance is accepted, its PR is merged on GitHub though CI's check failed, and its open card says why it isn't
 * Verified. The user marks it done anyway: it is Done, the card still reads Not verified, and CI's later pass makes it
 * Verified. Only GitHub (`gh`) and the clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { MARK_DONE_MESSAGES, UNVERIFIED_WHY } from "@featra/work-format";
import { PASS } from "./accepted-world.ts";
import { checksBecome, id, mergedOnGithub, onFeature, verified, withWindow } from "./ws-merged-world.ts";

describe("BUG-133: a story merged on GitHub without its checks passing, over the socket", () => {
  it("is accepted, says why it isn't Verified, is marked done by the user, and is Verified once CI passes", async () => {
    await withWindow(async ({ call, openCard, shows }) => {
      await openCard();
      await shows((v) => v.prState?.status?.checks === "failing");
      // Not merged yet, so it can't be finished this way.
      expect(await call("story.markDone")).toMatchObject({ ok: false, error: MARK_DONE_MESSAGES.notAccepted(id) });
      expect(await call("story.accept")).toMatchObject({ ok: true });
      expect(await call("story.markDone")).toMatchObject({ ok: false, error: MARK_DONE_MESSAGES.notMerged(id) });

      await mergedOnGithub();
      const stuck = await shows((v) => v.gaps.some((g) => g.action === "mark-done"));
      expect(stuck.status).toBe("Acceptance");
      expect(stuck.gaps.filter((g) => g.action === "mark-done")).toEqual([
        { step: "verified", text: `Not verified: ${UNVERIFIED_WHY.prFailed}.`, action: "mark-done" },
      ]);

      expect(await call("story.markDone")).toMatchObject({ ok: true, result: null });
      const done = await shows((v) => v.status === "Done");
      expect(done.gaps).toEqual([
        {
          step: "verified",
          text: `Not verified: ${UNVERIFIED_WHY.prFailed}. You marked it done anyway.`,
          action: null,
        },
      ]);
      expect(verified(done)).toBe(false);
      expect(onFeature().history.findLast((e) => e.field === "done-anyway")).toMatchObject({
        to: UNVERIFIED_WHY.prFailed,
        by: "user",
      });

      await checksBecome(PASS);
      const after = await shows(verified);
      expect(after).toMatchObject({ status: "Done", gaps: [] });
    });
  });
});
