/**
 * BUG-63: a finished feature's checks run again by the user's Run checks. From the moment it answers until the run
 * ends, the review screen doesn't offer Approve, and the screen has heard so: the approval as last read (checks passed)
 * no longer counts. An Approve that the merge refuses because they still run leaves nothing standing. Real feature
 * end, accept, checks, merge, scanner, watches, card lane and work-format rules on a real repository; the clock, the
 * check command (held until the test lets it go) and the chat manager are the stand-ins.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, featureApprovalOf, type FeatureMergeState } from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import { ChecksStillRunning } from "../src/feature-merge-notes.ts";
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
const approvedFile = () => join(dir(), ".git", "featra", "approved.json");
const kept = async (): Promise<string[]> =>
  JSON.parse(await readFile(approvedFile(), "utf8").catch(() => "[]")) as string[];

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

  it("refuses an Approve whose own read starts the run as still checking, recording no Accept", async () => {
    await w.start({ remote: false });
    await w.holdChecks();
    // The tip moved, and the click comes before any read of it: the merge's own read is the one that starts the run.
    await w.commitOn(FEATURE_BRANCH, "more.txt", "more\n");
    const tip = w.tip(FEATURE_BRANCH);
    const refused = w.features.approve(dir(), ID);
    // Decision B goes by the refusal's kind, not its words: a copy change can't make it record the Accept.
    await expect(refused).rejects.toBeInstanceOf(ChecksStillRunning);
    await expect(refused).rejects.toThrow(m.running);
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    expect(evidenceState(w.onFeature()).accepted).toBe(false);
    expect(await kept()).not.toContain(ID);
    await w.releaseChecks();
    await w.settle();
  });

  it("keeps an earlier Approve when one refused while they run comes after it", async () => {
    await w.start({ remote: false });
    // An earlier Approve, kept because its Accept couldn't be recorded on the branch.
    await mkdir(dirname(approvedFile()), { recursive: true });
    await writeFile(approvedFile(), JSON.stringify([ID]), "utf8");
    await w.restart();
    await w.holdChecks();
    await rerun();
    await expect(w.features.approve(dir(), ID)).rejects.toThrow(m.running);
    expect(await kept()).toEqual([ID]);
    await w.releaseChecks();
    await w.settle();
  });
});
