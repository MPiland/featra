/**
 * BUG-61: right after Start makes a feature's branch, the project's next read sees the feature started on it, though no
 * file watcher heard the new ref (as on macOS, late). Start creates the branch with `update-ref` and nobody has it
 * checked out, so a read reusing git's last answer would still have the feature in main, and a bug filed under it
 * right after would not go onto its branch. The Start tests' world (feature-start-fixture.ts: real repository, scanner,
 * draft writer, review and card lane; only the clock is faked), with watches whose file watcher never fires.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBugFiling } from "../src/bug-filing.ts";
import { ownedIn } from "../src/card-actions.ts";
import { createFeatureStart } from "../src/feature-start.ts";
import { createWorkWatches, type WorkWatches } from "../src/work-watch.ts";
import { clock } from "./draft-review-fixture.ts";
import { BRANCH, startFixture } from "./feature-start-fixture.ts";
import { silentWatch } from "./watch-spy.ts";

const { f, approved, onBranch } = startFixture();
let watches: WorkWatches;

beforeEach(() => {
  watches = createWorkWatches(f.scanner, () => {}, silentWatch);
});

afterEach(() => {
  watches.close();
});

describe("a feature just started", () => {
  it("is shown on its branch at once, and a bug filed under it right after goes onto the branch", async () => {
    const feature = await approved();
    await watches.watch(f.repo.main, () => {});
    const starts = createFeatureStart({ scan: watches.scan, now: () => clock, lane: f.lane });
    expect(await starts.start(f.repo.main, feature, "user")).toEqual({ branch: BRANCH });

    const shown = await watches.shown(f.repo.main);
    expect(ownedIn(shown, feature)?.owned.owner).toEqual({ kind: "feature", branch: BRANCH });
    const bugs = createBugFiling({ scan: watches.scan, now: () => clock, lane: f.lane });
    const report = { title: "Saves twice", description: "Saves twice, every time.", cause: null };
    const bug = await bugs.file(f.repo.main, report, `feature:${feature}`, "user");
    const scan = await watches.scan(f.repo.main);
    const path = ownedIn(scan, bug.id)?.owned.path ?? "";
    expect(ownedIn(scan, bug.id)?.owned.owner).toEqual({ kind: "feature", branch: BRANCH });
    expect(onBranch(path.slice(".featra/cards/".length))).toContain("title: Saves twice");
  });
});
