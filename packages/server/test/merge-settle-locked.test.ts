/**
 * BUG-34 review: a story's PR merged on GitHub, its card then committed onto the local feature branch while another git
 * keeps that branch's lock for longer than Featra waits. As with local changes in the way, the merge stands, the card
 * is settled on a later try, and nothing is reported as failed. Real merge, settle, scanner, card lane and git with a
 * real lock file; GitHub is the fake `gh` over a bare remote.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, parseCard } from "@featra/work-format";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1"));

describe("the card's commit on a feature branch another git keeps locked (BUG-34 review)", () => {
  it("leaves the branch as it was and says it settles later, so merging again settles it", async () => {
    await m.start();
    await m.verified();
    const local = m.tip(FEATURE_BRANCH);
    const lock = join(w.repo.main, ".git", "refs", "heads", `${FEATURE_BRANCH}.lock`);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, "");
    try {
      await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
        remains: [SETTLE_NOTES.feature(FEATURE_BRANCH)],
      });
    } finally {
      rmSync(lock, { force: true });
    }
    expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
    expect(m.tip(FEATURE_BRANCH)).toBe(local);
    expect(isMerged(await w.read())).toBe(false);
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
      remains: [SETTLE_NOTES.ahead(FEATURE_BRANCH, 1)],
    });
    expect(isMerged(onFeature())).toBe(true);
  });
});
