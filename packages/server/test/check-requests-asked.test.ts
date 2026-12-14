/**
 * BUG-64 CI (bug-checks-done-later.test.ts on main and PR #143): Run checks clicked while a run of the same card was
 * still under way, finishing its pane, answered as if it ran, and why the run made for it refused was lost. The real
 * request queue (check-requests.ts); the run each request makes is the test's, held until it says so, and nothing is
 * scanned.
 */
import { describe, expect, it } from "vitest";
import { createCheckRequests } from "../src/check-requests.ts";

const DONE = "That card is done.";

describe("Run checks asked while a run of the card is under way", () => {
  it("answers with why the run made for it refused", async () => {
    const requests = createCheckRequests(
      async () => null,
      () => {},
      "Checks",
    );
    let finish: (() => void) | undefined;
    const held = new Promise<void>((go) => {
      finish = go;
    });
    const runs: boolean[] = [];
    requests.runs(async (_dir, _id, { asked }) => {
      runs.push(asked);
      if (runs.length === 1) await held;
      return asked ? DONE : null;
    });

    const watched = requests.request("dir", "BUG-1");
    const clicked = requests.request("dir", "BUG-1", true);
    finish?.();

    expect(await clicked).toBe(DONE);
    expect(runs).toEqual([false, true]);
    await watched;
  });
});
