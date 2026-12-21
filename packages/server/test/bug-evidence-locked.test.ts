/**
 * BUG-34 review: a bug's checks are recorded by a commit on its feature's branch, which nobody has checked out (ADR
 * 0068). While another git keeps that branch's lock for longer than Featra waits, the record is tried again as when
 * the branch moved, then answers false, writing nothing, so the checks don't stay "running". Once the lock is let go
 * it records. Real services, sockets, scanner, card lane and git with a real lock file; only the Agent SDK and the
 * clock are faked. The check command isn't confirmed, so nothing but this test records.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checksRecordedMessage, evidenceState, type CheckOutcome } from "@featra/work-format";
import { createCardLane } from "../src/card-lane.ts";
import { recordBugEvidence } from "../src/check-evidence.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { clockNow, storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let b: BugBranch;
beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "checksWhere: local\ncheckCommand: node check.cjs\n" });
  b = bugBranch(w);
});
/** The scanner this test records through; closed before the repository goes, as its indexes hold it open. */
const scanner = createScanner(createRepoGit());
afterAll(async () => {
  await scanner.close();
  await w.close();
});

describe("recording a bug's checks on a branch another git keeps locked (BUG-34 review)", () => {
  it("writes nothing and answers false, then records once the lock is let go", async () => {
    const bug = await b.fileBug("Lost focus");
    const own = await b.commit("Try a fix", { "fix.txt": "a fix\n" });
    await b.commit(`${bug}: Acceptance`, {}, [{ id: bug, status: "Acceptance" }]);
    const tip = b.git("rev-parse", b.feature);
    const writes = {
      scan: scanner.scan,
      lane: createCardLane(),
      now: () => clockNow,
      git: createMergeGit(),
    };
    const outcome: CheckOutcome = { passed: true, acs: [], head: own, source: "local" };

    const lock = join(w.repo.main, ".git", "refs", "heads", `${b.feature}.lock`);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, "");
    try {
      await expect(recordBugEvidence(writes, w.dir, bug, outcome)).resolves.toBe(false);
    } finally {
      rmSync(lock, { force: true });
    }
    expect(b.git("rev-parse", b.feature)).toBe(tip);

    await expect(recordBugEvidence(writes, w.dir, bug, outcome)).resolves.toBe(true);
    expect(b.git("log", "-1", "--format=%s", b.feature)).toBe(checksRecordedMessage(bug));
    expect(evidenceState(b.onBranch(bug)).checkedHead).toBe(own);
  });
});
