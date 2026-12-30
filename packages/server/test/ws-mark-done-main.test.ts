/**
 * BUG-133's whole way over the real socket and the real services, on a real repository and bare remote: the user accepts
 * a story whose check failed, someone merges its PR on GitHub, the user marks it done anyway, then approves its feature
 * and merges it. Main then has the story Done, not Verified, with who decided it and why. Only GitHub (`gh`) and the
 * clock are stood in for.
 */
import { expect, it } from "vitest";
import { evidenceState, UNVERIFIED_WHY } from "@featra/work-format";
import { checksPass, mergedOnGithub, onMain, verified, withWindow } from "./ws-merged-world.ts";

it("a story marked done anyway reaches main with its feature as Done, not Verified, with who and why", async () => {
  await withWindow(async ({ call, openCard, shows }) => {
    await openCard();
    expect(await call("story.accept")).toMatchObject({ ok: true });
    await mergedOnGithub();
    await shows((v) => v.gaps.some((g) => g.action === "mark-done"));
    expect(await call("story.markDone")).toMatchObject({ ok: true, result: null });
    expect(verified(await shows((v) => v.status === "Done"))).toBe(false);

    await openCard("FEAT-1");
    const feature = await shows((v) => v.id === "FEAT-1" && v.pr !== null);
    await checksPass(feature.pr!);
    await shows((v) => v.id === "FEAT-1" && v.prState?.status?.checks === "passing");
    // Approve merges it to main too.
    expect(await call("feature.approve", "FEAT-1")).toMatchObject({ ok: true });

    expect(onMain("FEAT-1").status).toBe("done");
    const story = onMain("STORY-1");
    expect(story.status).toBe("Done");
    expect(evidenceState(story)).toMatchObject({ accepted: true, verified: false });
    expect(story.history.slice(-2)).toMatchObject([
      { field: "done-anyway", from: null, to: UNVERIFIED_WHY.prFailed, by: "user" },
      { field: "status", from: "Acceptance", to: "Done", by: "user" },
    ]);
  });
});
