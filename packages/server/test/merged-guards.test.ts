/**
 * What CI or a read of its checks may never do to a merged story (BUG-131): Done for another commit than the one that
 * was merged, Verified where the project's checks run on this computer, or written where the card isn't its feature's or
 * can't be read.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evidenceState, isMerged, mergedStory, parseCard } from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import { createCardLane } from "../src/card-lane.ts";
import { recordEvidence } from "../src/check-evidence.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { acceptedWorld, PASS, RUNNING } from "./accepted-world.ts";
import { card, cardRepo, T0, withIdentity, type CardRepo } from "./card-repo.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

describe("a story merged on GitHub", () => {
  const m = mergeWorld();
  const { w } = m;
  const { nextPoll, accept, checksAre, inAcceptance, mergedOnGithub, onFeature, working } = acceptedWorld(m);

  it("isn't Done by its Accept while the merged commit's checks run, when its Verified names no commit", async () => {
    await inAcceptance(PASS);
    // As an older Featra left it.
    const old = await w.read();
    await w.repo.write(w.tree, { ...old, history: old.history.filter((e) => !/^(checked|ci):/.test(e.to ?? "")) });
    await writeFile(join(w.tree, "late.txt"), "story\n");
    w.repo.commit(w.tree, "After CI's pass");
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    await checksAre(RUNNING);
    const head = await mergedOnGithub();
    await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    expect(evidenceState(onFeature()).verified).toBe(false);

    const tree = join(w.repo.root, "feature");
    w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
    await w.settle();
    await accept();
    const there = async () => parseCard(await w.repo.read(tree, "STORY-1"));
    expect(evidenceState(await there())).toMatchObject({ accepted: true, verified: false });
    expect((await there()).status).toBe("Acceptance");
    await checksAre(PASS, head);
    for (let i = 0; i < 5; i++) await nextPoll();
    expect(evidenceState(await there())).toMatchObject({ verified: true, checkedHead: head });
    expect((await there()).status).toBe("Done");
  });

  it("isn't Verified by CI's pass where the project's checks run on this computer", async () => {
    await m.start({ yaml: "checksWhere: local\n" });
    await working();
    await w.moveOn("In Review");
    await checksAre(PASS);
    await nextPoll();
    await w.moveOn("Acceptance");
    await accept();
    await mergedOnGithub();
    for (let i = 0; i < 3; i++) await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });
    expect(onFeature().status).toBe("Acceptance");
  });
});

const waiting = () =>
  mergedStory(card("STORY-1", "story", "FEAT-1", "Acceptance", { branch: "story-1" }), "feature/1", "system", T0);

describe("evidence of a merged story that no checkout has", () => {
  let repo: CardRepo;
  let scanner: ReturnType<typeof createScanner>;
  const lane = createCardLane();

  beforeEach(async () => {
    scanner = createScanner(createRepoGit());
    repo = await cardRepo();
    withIdentity(repo);
    await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
    await repo.write(repo.main, waiting());
    repo.commit(repo.main, "plan");
  });
  afterEach(async () => {
    await scanner.close();
    await repo.dispose();
  });

  const record = () => {
    const deps = { scan: scanner.scan, lane, now: () => new Date(T0), git: createMergeGit() };
    return recordEvidence(deps, repo.main, "STORY-1", { passed: true, acs: [], head: "a".repeat(40) }, null);
  };
  const owned = async () => ownedIn(await scanner.scan(repo.main), "STORY-1");
  const tip = (branch: string) => repo.git(repo.main, "rev-parse", `refs/heads/${branch}`);

  it("commits nothing on the main branch once its feature is there", async () => {
    repo.git(repo.main, "checkout", "-q", "-b", "other");
    expect(await owned()).toMatchObject({ root: null, owned: { owner: { kind: "main" } } });
    const before = tip("main");
    expect(await record()).toBe(false);
    expect(tip("main")).toBe(before);
  });

  it("commits nothing over a card that can't be read on its feature's branch", async () => {
    repo.git(repo.main, "branch", "feature/1");
    await repo.commitOn("feature/1", (tree) => writeFile(repo.file(tree, "STORY-1"), ""), "Empty the card");
    expect(await owned()).toMatchObject({ root: null, owned: { owner: { kind: "feature" }, ownerUnread: true } });
    const before = tip("feature/1");
    expect(await record()).toBe(false);
    expect(tip("feature/1")).toBe(before);
  });
});
