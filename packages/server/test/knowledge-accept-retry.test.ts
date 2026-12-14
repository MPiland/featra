/**
 * STORY-98 review fixes: Verified after an Accept that wrote knowledge is for the commit the branch is at, not for
 * whether this call made the commit. An Accept retried after its card write failed (the knowledge commit made, the
 * card not) still withdraws Verified, and a check result read for the commit before Accept doesn't restore it. A real
 * git repository with a started feature, the real sockets, card lane, worktrees and work-format rules; only the Agent
 * SDK and the clock are faked (story-fixture.ts).
 */
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeId,
  evidenceState,
  handInOf,
  setStatus,
  withCheckEvidence,
  type KnowledgeChange,
} from "@featra/work-format";
import { createCardLane } from "../src/card-lane.ts";
import { recordEvidence } from "../src/check-evidence.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { clockNow, storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const git = (tree: string, ...args: string[]) => w.repo.git(tree, ...args).trim();
const branch = () => git(five(), "branch", "--show-current");
const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const AT = "2026-11-10T12:00:00Z";

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: propose\n" });
  const lead = await w.agentOf(w.drafter);
  const session = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-5")).chat);
  session.socket.send({ id: 1, method: "knowledge.handIn", params: { changes: [NOTE] } });
  const handedIn = await session.socket.next((f) => f.id === 1);
  if (!handedIn.ok) throw new Error(`The hand-in was refused: ${JSON.stringify(handedIn)}`);
});
afterAll(() => w.close());

describe("an Accept whose knowledge commit was made but whose card write failed", () => {
  it("withdraws Verified on the retry, since the branch moved past the commit it was for", async () => {
    // In Acceptance, Verified by checks that ran on the branch's tip.
    const head = git(w.repo.main, "rev-parse", branch());
    const card = setStatus(await w.card("STORY-5", five()), "Acceptance", "developer", AT);
    const config = (await createScanner(createRepoGit()).scan(w.dir))!.collected.config;
    const verified = withCheckEvidence(card, config, { passed: true, acs: [], head }, "system", AT);
    expect(evidenceState(verified)).toMatchObject({ verified: true, checkedHead: head });
    await w.repo.write(five(), verified);

    const review = [{ id: changeId(NOTE), keep: true }];
    expect(await w.window.ask("story.accept", { dir: w.dir, id: "STORY-5", review })).toMatchObject({ ok: true });
    expect(git(w.repo.main, "rev-parse", `${branch()}~1`)).toBe(head);
    // The card write after the commit is lost: the card is as it was before Accept.
    await w.repo.write(five(), verified);

    expect(await w.window.ask("story.accept", { dir: w.dir, id: "STORY-5", review })).toMatchObject({ ok: true });
    const after = await w.card("STORY-5", five());
    expect(evidenceState(after)).toMatchObject({ accepted: true, verified: false });
    expect(after.status).toBe("Acceptance");
    expect(handInOf(after)?.pending).toEqual([]);
  });

  it("doesn't take Verified back from a check result for the commit before Accept", async () => {
    const tip = git(w.repo.main, "rev-parse", branch());
    const before = git(w.repo.main, "rev-parse", `${branch()}~1`);
    const scanner = createScanner(createRepoGit());
    const deps = { scan: (dir: string) => scanner.scan(dir), lane: createCardLane(), now: () => clockNow };
    // A run that started before Accept ends after it, with the old commit's verdict.
    await recordEvidence(deps, w.dir, "STORY-5", { passed: true, acs: [], head: before });
    expect(evidenceState(await w.card("STORY-5", five()))).toMatchObject({ accepted: true, verified: false });
    // The tip's own verdict still counts.
    await recordEvidence(deps, w.dir, "STORY-5", { passed: true, acs: [], head: tip });
    const done = await w.card("STORY-5", five());
    expect(evidenceState(done)).toMatchObject({ accepted: true, verified: true, checkedHead: tip });
    expect(done.status).toBe("Done");
    await scanner.close();
  });
});
