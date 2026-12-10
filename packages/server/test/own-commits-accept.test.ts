/**
 * BUG-61: the user approves a feature right after its Dev Lead wrote its summary, which Featra committed onto the
 * feature's branch, not checked out; no file watcher heard that ref move. The Approve's read must see the summary's
 * commit: it accepts and merges the feature as its branch has it, summary and all. The feature end tests' world
 * (feature-end-world.ts: real repository, scanner, watches, card lane, feature end, checks and merge; the clock, the
 * check command and the chat manager faked) with a file watcher that never fires, and no GitHub.
 */
import { describe, expect, it } from "vitest";
import { evidenceState, summaryOf } from "@featra/work-format";
import { createCardLane } from "../src/card-lane.ts";
import { createFeatureSummary } from "../src/feature-summary.ts";
import { featureWorld, LEAD } from "./feature-end-world.ts";
import { silentWatch } from "./watch-spy.ts";

const w = featureWorld({ watchFolder: silentWatch });

describe("Approve right after the Dev Lead's summary, with no git event heard", () => {
  it("accepts and merges the feature with its summary", async () => {
    await w.start({ remote: false });
    const chats = { list: () => [{ id: "chat-1", story: { id: "STORY-1", parent: LEAD } }] };
    const summary = createFeatureSummary({
      scan: w.watches.scan,
      now: w.clock.now,
      lane: createCardLane(),
      chats: chats as unknown as Parameters<typeof createFeatureSummary>[0]["chats"],
    });
    await summary.write(w.repo.main, { feature: "FEAT-1", summary: "Sign in works." }, LEAD);
    await w.settle();
    await expect(w.features.approve(w.repo.main, "FEAT-1")).resolves.toEqual({ remains: [] });
    const done = w.onMain();
    expect(done.status).toBe("done");
    expect(evidenceState(done).accepted).toBe(true);
    expect(summaryOf(done)?.text).toBe("Sign in works.");
  });
});
