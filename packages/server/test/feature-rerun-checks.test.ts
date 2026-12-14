/**
 * BUG-63: a finished feature's checks run again by the user's Run checks. From the moment it answers until the run
 * ends, the review screen doesn't offer Approve, and the screen has heard so: the approval as last read (checks passed)
 * no longer counts. An Approve that the merge refuses because they still run leaves nothing standing. Real feature
 * end, accept, checks, merge, scanner, watches, card lane and work-format rules on a real repository; the clock, the
 * check command (held until the test lets it go) and the chat manager are the stand-ins.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, featureApprovalOf, type FeatureMergeState } from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";

const w = featureWorld();
const ID = "FEAT-1";
const dir = () => w.repo.main;
const state = () => w.features.mergeState(dir(), ID);
const rerun = () => w.features.rerunChecks(dir(), ID);
const m = FEATURE_END_MESSAGES;

/** Where FEAT-1's approval stands on its review screen, as the server builds it. */
async function approval() {
  const scan = await w.watches.scan(dir());
  const feature = ownedIn(scan, ID)?.owned.card;
  if (!scan || !feature) return null;
  return featureApprovalOf(
    feature,
    scan.resolution.cards.map((c) => c.card),
    scan.collected.config,
    state(),
  );
}

/** The Approves kept for the project until their merge settles (feature-approvals.ts), as its file has them. */
const kept = async (): Promise<string[]> =>
  JSON.parse(await readFile(join(dir(), ".git", "featra", "approved.json"), "utf8").catch(() => "[]")) as string[];

/** What a watcher of the project last heard of FEAT-1's merge state, as the review watch reads it. */
async function heard() {
  const values: (FeatureMergeState | undefined)[] = [];
  const { value, stop } = await w.watches.observe(
    dir(),
    () => state(),
    (next) => values.push(next),
  );
  values.push(value);
  return { last: () => values.at(-1), stop };
}

describe("a feature's checks run again (BUG-63)", () => {
  it("doesn't offer Approve from the moment Run checks answers until the run ends", async () => {
    await w.start({ remote: false });
    expect(state()).toEqual({ mergeable: true, blocked: null });
    const watch = await heard();
    await w.holdChecks();
    await rerun();
    expect(w.features.checksFor(dir(), ID)?.running).toBe(true);
    expect(state()).toEqual({ mergeable: false, blocked: m.running });
    expect(watch.last()).toEqual({ mergeable: false, blocked: m.running });
    expect(await approval()).toEqual({ step: "approve", ready: false, reason: m.running, base: "main" });
    await w.releaseChecks();
    await w.settle();
    expect(state()).toEqual({ mergeable: true, blocked: null });
    expect(watch.last()).toEqual({ mergeable: true, blocked: null });
    watch.stop();
  });

  it("refuses Approve while they run, recording no Accept, and offers it again once they pass", async () => {
    await w.start({ remote: false });
    await w.holdChecks();
    await rerun();
    const [main, tip] = [w.tip("main"), w.tip(FEATURE_BRANCH)];
    await expect(w.features.approve(dir(), ID)).rejects.toThrow(m.running);
    expect(w.tip("main")).toBe(main);
    // Nothing stands of the click: no Accept on the branch, and no Approve kept for a PR merged on GitHub to settle.
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    expect(evidenceState(w.onFeature()).accepted).toBe(false);
    expect(await kept()).not.toContain(ID);
    await w.releaseChecks();
    await w.settle();
    expect(await approval()).toEqual({ step: "approve", ready: true, reason: null, base: "main" });
  });
});
