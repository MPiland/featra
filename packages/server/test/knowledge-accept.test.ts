/**
 * STORY-98: under Propose edits, accepting a story writes the waiting knowledge changes the user keeps, as reworded,
 * onto its branch before it merges, all or none, and drops the rest; a change that no longer fits leaves it in
 * Acceptance with nothing written. A real git repository with a started feature, the real window and agent sockets,
 * card lane, worktrees and work-format rules; only the Agent SDK and the clock are faked (story-fixture.ts).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeId,
  DEFAULT_CONFIG as config,
  evidenceState,
  handInOf,
  KNOWLEDGE_REVIEW_MESSAGES,
  MERGE_MESSAGES,
  mergeRefusal,
  recordEvidence,
  setStatus,
  type CardView,
  type KnowledgeChange,
} from "@featra/work-format";
import { acceptKnowledgeMessage } from "../src/knowledge-accept.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let session: Client;
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const git = (tree: string, ...args: string[]) => w.repo.git(tree, ...args).trim();
const branch = () => git(five(), "branch", "--show-current");
/** A file as the story's branch has it, null when it has none. */
const onBranch = (file: string) => {
  try {
    return git(w.repo.main, "show", `${branch()}:${file}`);
  } catch {
    return null;
  }
};
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);

async function handIn(changes: readonly KnowledgeChange[]) {
  const id = Math.floor(Math.random() * 1e9);
  session.socket.send({ id, method: "knowledge.handIn", params: { changes } });
  return session.socket.next((f) => f.id === id);
}
/** STORY-5 moved to Acceptance by its session, Verified by its checks, as the card in its worktree. */
async function toAcceptance() {
  const card = await w.card("STORY-5", five());
  const moved = setStatus(card, "Acceptance", "developer", "2026-11-10T12:00:00Z");
  await w.repo.write(five(), recordEvidence(moved, "verified", "system", "2026-11-10T12:00:00Z"));
}
const accept = (review?: unknown) =>
  w.window.ask("story.accept", { dir: w.dir, id: "STORY-5", ...(review === undefined ? {} : { review }) });
const keepAll = (changes: readonly KnowledgeChange[]) => changes.map((c) => ({ id: changeId(c), keep: true }));

const FIX: KnowledgeChange = {
  kind: "term",
  term: "Hand-in",
  definition: "What a session learned, handed in.",
  fix: true,
};
const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const REVIEW: KnowledgeChange = { kind: "term", term: "Review", definition: "What the user does at Accept." };
const DECISION: KnowledgeChange = {
  kind: "decision",
  decision: "Keep hand-ins on the card",
  why: "It travels.",
  rejected: [],
};

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: propose\n" });
  const lead = await w.agentOf(w.drafter);
  session = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-5")).chat);
});
afterAll(() => w.close());

describe("accepting a story whose hand-in waits for review", () => {
  it("refuses, writing nothing, when a kept change no longer fits; the story stays in Acceptance", async () => {
    // The session logged the term, handed in a fix to it, then dropped the term from CONTEXT.md.
    const context = (await text(five(), "CONTEXT.md")) ?? "";
    await writeFile(join(five(), "CONTEXT.md"), `${context}\n- **Hand-in** — What a session learned.\n`);
    git(five(), "add", "CONTEXT.md");
    git(five(), "commit", "-q", "-m", "Log the term");
    expect(await handIn([FIX])).toMatchObject({ ok: true, result: { state: "pending", kept: 1 } });
    await writeFile(join(five(), "CONTEXT.md"), context);
    git(five(), "commit", "-q", "-am", "Drop the term");
    await toAcceptance();
    const tip = git(w.repo.main, "rev-parse", branch());
    const before = await w.card("STORY-5", five());

    const refused = await accept(keepAll([FIX]));
    expect(refused.ok).toBe(false);
    expect(String(refused.error)).toMatch(/^Not accepted: a knowledge change no longer fits\. "Hand-in": /);
    expect(String(refused.error).startsWith(KNOWLEDGE_REVIEW_MESSAGES.noFit([]).trim())).toBe(true);
    expect(git(w.repo.main, "rev-parse", branch())).toBe(tip);
    const after = await w.card("STORY-5", five());
    expect(after).toEqual(before);
    expect(evidenceState(after).accepted).toBe(false);
    expect(after.status).toBe("Acceptance");
  });

  it("refuses a review listed before the next hand-in, which replaced the waiting changes", async () => {
    expect(await handIn([NOTE, REVIEW, DECISION])).toMatchObject({ ok: true, result: { state: "pending", kept: 3 } });
    expect(handInOf(await w.card("STORY-5", five()))?.pending.map((p) => p.change)).toEqual([NOTE, REVIEW, DECISION]);
    expect(await accept(keepAll([FIX]))).toMatchObject({ ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.stale });
  });

  it("refuses an Accept with no review while changes wait: a Work row's or a chat's writes none unseen", async () => {
    const tip = git(w.repo.main, "rev-parse", branch());
    expect(await accept()).toMatchObject({ ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.needed });
    expect(git(w.repo.main, "rev-parse", branch())).toBe(tip);
    expect(evidenceState(await w.card("STORY-5", five())).accepted).toBe(false);
  });

  it("refuses a term renamed to one its file already has, naming it, instead of dropping it unseen", async () => {
    const context = (await text(five(), "CONTEXT.md")) ?? "";
    await writeFile(join(five(), "CONTEXT.md"), `${context}\n- **Owner copy** — The card's own file.\n`);
    git(five(), "add", "CONTEXT.md");
    git(five(), "commit", "-q", "-m", "Log the owner copy");
    const tip = git(w.repo.main, "rev-parse", branch());
    const review = [...keepAll([NOTE, DECISION]), { id: changeId(REVIEW), keep: true, fields: { term: "Owner copy" } }];
    expect(await accept(review)).toMatchObject({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.taken("Owner copy", "CONTEXT.md"),
    });
    expect(git(w.repo.main, "rev-parse", branch())).toBe(tip);
    expect(evidenceState(await w.card("STORY-5", five())).accepted).toBe(false);
  });

  it("writes the ticked changes, as edited, by one commit on its branch, and drops the unticked one", async () => {
    const tip = git(w.repo.main, "rev-parse", branch());
    const review = [
      { id: changeId(NOTE), keep: false },
      { id: changeId(REVIEW), keep: true, fields: { definition: "What the user does before Accept." } },
      { id: changeId(DECISION), keep: true },
    ];
    expect(await accept(review)).toMatchObject({ ok: true });

    expect(git(w.repo.main, "rev-parse", `${branch()}~1`)).toBe(tip);
    expect(git(w.repo.main, "log", "-1", "--format=%s", branch())).toBe(acceptKnowledgeMessage("STORY-5"));
    expect(onBranch("CONTEXT.md")).toContain("- **Review** — What the user does before Accept.");
    expect(onBranch("CONTEXT.md")).not.toContain("What the user does at Accept.");
    expect(onBranch("decisions.md")).toContain("Keep hand-ins on the card");
    expect(onBranch("NOTES.md") ?? "").not.toContain("Unit suites");
    // The entries name the session that handed them in, and the card.
    expect(onBranch("decisions.md")).toMatch(/Session: Developer chat \w+\n\s+- Card: STORY-5/);
    // Its worktree has the commit, with nothing left uncommitted but the card.
    expect(await text(five(), "CONTEXT.md")).toContain("What the user does before Accept.");
    expect(git(five(), "status", "--porcelain").split("\n").filter(Boolean)).toEqual([
      expect.stringMatching(/\.featra\/cards\/STORY-5-card\.md$/),
    ]);

    const card = await w.card("STORY-5", five());
    const kept = handInOf(card);
    expect(kept?.pending).toEqual([]);
    expect(kept?.from).toBeUndefined();
    expect(kept?.written.map((c) => c.change)).toEqual([
      { ...REVIEW, definition: "What the user does before Accept." },
      DECISION,
    ]);
    // Accepted, and waiting in Acceptance for its checks on the new commit: Verified was for the one before.
    expect(evidenceState(card)).toMatchObject({ accepted: true, verified: false });
    expect(card.status).toBe("Acceptance");
  });

  it("withdraws the Accept on a new hand-in, so the review and Accept are offered again and Merge waits", async () => {
    expect(await handIn([NOTE])).toMatchObject({ ok: true, result: { state: "pending", kept: 1 } });
    const card = await w.card("STORY-5", five());
    expect(evidenceState(card).accepted).toBe(false);
    expect(card.history.at(-1)).toMatchObject({ field: "accepted", to: "withdrawn", by: "system" });
    const view = (await w.window.ask("card.watch", { dir: w.dir, id: "STORY-5" })).result as CardView;
    expect(view.awaiting).toBe(true);
    expect(view.review?.map((r) => r.id)).toEqual([changeId(NOTE)]);
    const owner = { kind: "worktree" as const, branch: branch(), path: five() };
    const verified = recordEvidence(card, "verified", "system", "2026-11-10T13:00:00Z");
    expect(mergeRefusal({ card: verified, owner, shownFrom: owner, path: "c.md" }, "STORY-5", config, true)).toBe(
      MERGE_MESSAGES.knowledgeWaits("STORY-5"),
    );
  });
});
