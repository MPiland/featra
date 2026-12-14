/**
 * STORY-97: a story's or bug's session hands in its knowledge changes, on the real services. A real git repository
 * with a started feature, the real agent socket, card lane, worktrees, card watch and work-format rules; only the
 * Agent SDK and the clock are faked (story-fixture.ts). The project's knowledge setting is Edit unless a test says.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handInOf, newCard, newKnowledgeFile, PLAN_MESSAGES, type CardView } from "@featra/work-format";
import { HAND_IN_ERRORS } from "../src/knowledge-hand-in.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let lead: Client;
let session: Client;
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);
const setting = (knowledge: string) =>
  writeFile(join(w.dir, ".featra", "config.yaml"), `version: 1\nknowledge: ${knowledge}\n`);

/** One `knowledge.handIn` through a chat's agent socket: its answer frame. */
async function handIn(agent: Client, params: Record<string, unknown>) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method: "knowledge.handIn", params });
  return agent.socket.next((f) => f.id === id);
}

/** The changes kept on a card, written and waiting. */
const stored = (card: Parameters<typeof handInOf>[0]) => {
  const kept = handInOf(card);
  return kept && { written: kept.written.map((c) => c.change), pending: kept.pending.map((c) => c.change) };
};
/** STORY-5's card as the card pane gets it. */
const view = async () => (await w.window.ask("card.watch", { dir: w.dir, id: "STORY-5" })).result as CardView;
const NOTE = { kind: "note", topic: "Unit suites", note: "Run them one at a time." } as const;
const TERM = { kind: "term", term: "Hand-in", definition: "What a session learned, handed in at the end." } as const;
const DECISION = { kind: "decision", decision: "Keep hand-ins on the card", why: "It travels.", rejected: [] } as const;

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: edit\n" });
  lead = await w.agentOf(w.drafter);
  session = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-5")).chat);
});
afterAll(() => w.close());

describe("under Edit", () => {
  it("writes the changes onto the story's branch, its worktree, creating NOTES.md, and keeps them on the card", async () => {
    const contextBefore = await text(five(), "CONTEXT.md");
    expect(await text(five(), "NOTES.md")).toBeNull();
    expect(await handIn(session, { changes: [NOTE, TERM, DECISION] })).toMatchObject({
      ok: true,
      result: {
        card: "STORY-5",
        state: "written",
        files: ["NOTES.md", "CONTEXT.md", "decisions.md"],
        kept: 3,
        already: [],
      },
    });
    const notes = await text(five(), "NOTES.md");
    expect(notes?.startsWith(newKnowledgeFile("NOTES.md"))).toBe(true);
    expect(notes).toMatch(/- \*\*Unit suites\*\* — Run them one at a time\. <!-- featra:story-5-\w+ -->\n$/);
    expect(await text(five(), "CONTEXT.md")).toContain(`- **Hand-in** — ${TERM.definition}`);
    expect(await text(five(), "CONTEXT.md")).not.toBe(contextBefore);
    expect(await text(five(), "decisions.md")).toContain("Keep hand-ins on the card");
    // The user's own checkout is not touched.
    expect(await text(w.dir, "NOTES.md")).toBeNull();
    expect(stored(await w.card("STORY-5", five()))).toEqual({ written: [NOTE, TERM, DECISION], pending: [] });
  });

  it("does not add a fact already logged", async () => {
    const before = await text(five(), "NOTES.md");
    expect(await handIn(session, { changes: [{ ...NOTE, note: "Said again." }] })).toMatchObject({
      ok: true,
      result: { state: "written", files: [], kept: 0, already: [{ ...NOTE, note: "Said again." }] },
    });
    expect(await text(five(), "NOTES.md")).toBe(before);
  });

  it("removes the card's own entry, and refuses another card's, changing nothing", async () => {
    const theirs = "- 2026-01-01 — Theirs <!-- featra:ab12 -->\n  - Why: Because.\n  - Card: STORY-6\n";
    await writeFile(join(five(), "decisions.md"), `${await text(five(), "decisions.md")}${theirs}`);
    const before = { notes: await text(five(), "NOTES.md"), decisions: await text(five(), "decisions.md") };
    const refused = await handIn(session, {
      changes: [
        { kind: "remove", file: "NOTES.md", entry: "Unit suites" },
        { kind: "remove", file: "decisions.md", entry: "Theirs" },
      ],
    });
    expect(refused).toMatchObject({
      ok: false,
      error: HAND_IN_ERRORS.refused([PLAN_MESSAGES.notOwn(2, `"Theirs"`, "decisions.md", "STORY-5")]),
    });
    expect(await text(five(), "NOTES.md")).toBe(before.notes);
    expect(await text(five(), "decisions.md")).toBe(before.decisions);

    expect(
      await handIn(session, { changes: [{ kind: "remove", file: "NOTES.md", entry: "Unit suites" }] }),
    ).toMatchObject({ ok: true, result: { files: ["NOTES.md"], kept: 1 } });
    expect(await text(five(), "NOTES.md")).not.toContain("Unit suites");
  });

  it("lists the written changes by file in the Accept view once the story waits for acceptance", async () => {
    expect((await view()).knowledge).toBeUndefined();
    const id = Math.floor(Math.random() * 1e9);
    session.socket.send({ id, method: "card.update", params: { stage: "Acceptance" } });
    expect(await session.socket.next((f) => f.id === id)).toMatchObject({ ok: true });
    // The note was added and then removed by the same card, so the pair leaves the list (STORY-97 review).
    expect((await view()).knowledge?.map((g) => g.file)).toEqual(["CONTEXT.md", "decisions.md"]);
  });
});

describe("under Propose edits", () => {
  it("writes nothing yet, and keeps the list on the card for review", async () => {
    await setting("propose");
    try {
      const questions = await text(five(), "open-questions.md");
      const question = { kind: "question", question: "Who reviews hand-ins?", context: "STORY-98." } as const;
      expect(await handIn(session, { changes: [question] })).toMatchObject({
        ok: true,
        result: { state: "pending", files: [], kept: 1 },
      });
      expect(await text(five(), "open-questions.md")).toBe(questions);
      expect(stored(await w.card("STORY-5", five()))?.pending).toEqual([question]);
    } finally {
      await setting("edit");
    }
  });
});

describe("bugs", () => {
  it("hand in the same way: their Dev Lead hands in for them, onto the bug's branch", async () => {
    const bug = newCard(
      { id: "BUG-1", type: "bug", title: "Broken thing", status: "In Progress", parent: "FEAT-2" },
      "user",
      "2026-11-10T08:00:00Z",
    );
    // The bug's working copy: its own branch, checked out in a worktree.
    const tree = w.repo.worktree("featra/bug-1-broken-thing", "bug-1");
    await w.repo.write(tree, bug);
    w.repo.commit(tree, "bug");
    const note = { kind: "note", topic: "Repro", note: "Open it twice." } as const;
    expect(await handIn(lead, { card: "BUG-1", changes: [note] })).toMatchObject({
      ok: true,
      result: { card: "BUG-1", state: "written", files: ["NOTES.md"] },
    });
    expect(await text(tree, "NOTES.md")).toMatch(/- \*\*Repro\*\* — Open it twice\. <!-- featra:bug-1-\w+ -->/);
    expect(stored(await w.card("BUG-1", tree))).toEqual({ written: [note], pending: [] });
  });

  it("but a feature is refused", async () => {
    expect(await handIn(lead, { card: "FEAT-2", changes: [] })).toMatchObject({
      ok: false,
      error: expect.stringContaining("FEAT-2"),
    });
  });
});
