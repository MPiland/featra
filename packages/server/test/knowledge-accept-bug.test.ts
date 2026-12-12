/**
 * STORY-98: a bug's hand-in waits for review the same way, and its Accept writes the changes kept. A bug has no
 * worktree: the Dev Lead hands in for it by a commit on its feature's branch, and the user accepts it where that branch
 * is checked out, which the knowledge commit fast-forwards. A real git repository with a started feature, a bug filed
 * through the window socket, the real agent socket, card lane and work-format rules; only the Agent SDK and the clock
 * are faked.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  handInOf,
  parseCard,
  serializeCard,
  setStatus,
  withHandIn,
  type KnowledgeChange,
} from "@featra/work-format";
import { acceptKnowledgeMessage } from "../src/knowledge-accept.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let lead: Client;
let bug: string;
let feature: string;
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
/** The bug's card file on the feature's branch. */
const bugFile = () =>
  `.featra/cards/${
    git("ls-tree", "--name-only", `${feature}:.featra/cards`)
      .split("\n")
      .find((n) => n.startsWith(`${bug}-`)) ?? ""
  }`;
const bugCard = () => parseCard(git("show", `${feature}:${bugFile()}`));

const NOTE: KnowledgeChange = { kind: "note", topic: "Focus", note: "The composer takes focus back after a send." };
const DECISION: KnowledgeChange = {
  kind: "decision",
  decision: "Refocus after a send",
  why: "Typing goes on.",
  rejected: [],
};

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: propose\n" });
  lead = await w.agentOf(w.drafter);
  const filed = await w.window.ask("bug.file", {
    dir: w.dir,
    title: "Lost focus",
    description: "",
    cause: "FEAT-2",
    placement: "feature:FEAT-2",
  });
  bug = (filed.result as { id: string }).id;
  feature = git("for-each-ref", "--format=%(refname:short)", "refs/heads/feature/").split("\n")[0]!;
});
afterAll(() => w.close());

describe("accepting a bug whose hand-in waits for review", () => {
  it("writes the kept changes, as edited, onto its feature's branch, and its checkout fast-forwards", async () => {
    const id = Math.floor(Math.random() * 1e9);
    lead.socket.send({ id, method: "knowledge.handIn", params: { card: bug, changes: [NOTE, DECISION] } });
    expect(await lead.socket.next((f) => f.id === id)).toMatchObject({ ok: true, result: { state: "pending" } });
    const file = bugFile();
    const waiting = setStatus(bugCard(), "Acceptance", "dev-lead", "2026-11-10T12:00:00Z");
    await w.repo.commitOn(feature, (tree) => writeFile(join(tree, file), serializeCard(waiting)), "Fixed");

    const home = git("branch", "--show-current");
    git("checkout", "-q", feature);
    try {
      const tip = git("rev-parse", feature);
      const review = [
        { id: changeId(NOTE), keep: true, fields: { note: "The composer takes focus back after each send." } },
        { id: changeId(DECISION), keep: false },
      ];
      expect(await w.window.ask("story.accept", { dir: w.dir, id: bug, review })).toMatchObject({ ok: true });
      expect(git("rev-parse", `${feature}~1`)).toBe(tip);
      expect(git("log", "-1", "--format=%s", feature)).toBe(acceptKnowledgeMessage(bug));
      expect(git("show", `${feature}:NOTES.md`)).toContain(
        "- **Focus** — The composer takes focus back after each send.",
      );
      expect(git("ls-tree", "--name-only", feature, "decisions.md")).toBe("");
      expect(git("rev-parse", "HEAD")).toBe(git("rev-parse", feature));

      // The accept is on the card in the checkout, as every mark is; the changes are written, none wait.
      const card = parseCard(await readFile(join(w.repo.main, file), "utf8"));
      expect(evidenceState(card).accepted).toBe(true);
      expect(handInOf(card)?.pending).toEqual([]);
      expect(handInOf(card)?.written.map((c) => c.change)).toEqual([
        { ...NOTE, note: "The composer takes focus back after each send." },
      ]);
      // A bug has no session to send it back to.
      expect(await w.window.ask("story.sendBack", { dir: w.dir, id: bug, reason: "No." })).toMatchObject({
        ok: false,
        error: ACCEPT_MESSAGES.notStory(bug),
      });
    } finally {
      git("checkout", "-q", "--force", home);
      await writeFile(join(w.dir, ".featra", "config.yaml"), "version: 1\nknowledge: propose\n");
    }
  });

  it("is accepted from anywhere when no checkout has its feature's branch: one commit with its knowledge", async () => {
    // The Dev Lead hands in for a bug only while its feature's branch isn't checked out, as here.
    const filed = await w.window.ask("bug.file", {
      dir: w.dir,
      title: "Lost scroll",
      description: "",
      cause: "FEAT-2",
      placement: "feature:FEAT-2",
    });
    bug = (filed.result as { id: string }).id;
    const id = Math.floor(Math.random() * 1e9);
    lead.socket.send({ id, method: "knowledge.handIn", params: { card: bug, changes: [NOTE_TOO] } });
    expect(await lead.socket.next((f) => f.id === id)).toMatchObject({ ok: true, result: { state: "pending" } });
    const file = bugFile();
    const waiting = setStatus(bugCard(), "Acceptance", "dev-lead", "2026-11-10T12:00:00Z");
    await w.repo.commitOn(feature, (tree) => writeFile(join(tree, file), serializeCard(waiting)), "Fixed");
    const tip = git("rev-parse", feature);

    // The Work row and the card offer Accept, with the review, though the card can't be edited here.
    const view = await w.window.ask("card.watch", { dir: w.dir, id: bug });
    expect(view.result).toMatchObject({ awaiting: true, acceptOnBranch: true, readOnly: expect.any(String) });
    const review = [{ id: changeId(NOTE_TOO), keep: true }];
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug, review })).toMatchObject({ ok: true });

    // One commit on the branch: the note and the accepted card together.
    expect(git("rev-parse", `${feature}~1`)).toBe(tip);
    expect(git("log", "-1", "--format=%s", feature)).toBe(acceptKnowledgeMessage(bug));
    expect(git("diff", "--name-only", `${feature}~1`, feature).split("\n").toSorted()).toEqual(
      [file, "NOTES.md"].toSorted(),
    );
    expect(git("show", `${feature}:NOTES.md`)).toContain("- **Scroll** — The list keeps its place.");
    const card = bugCard();
    expect(evidenceState(card).accepted).toBe(true);
    expect(handInOf(card)?.pending).toEqual([]);
    expect(card.status).toBe("Acceptance");
  });

  it("tells a second Accept that the bug is already accepted, not that its review is stale", async () => {
    const tip = git("rev-parse", feature);
    const review = [{ id: changeId(NOTE_TOO), keep: true }];
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug, review })).toMatchObject({
      ok: false,
      error: ACCEPT_MESSAGES.accepted(bug),
    });
    expect(git("rev-parse", feature)).toBe(tip);
  });

  it("names the user who accepted it in an entry whose hand-in names no session", async () => {
    const filed = await w.window.ask("bug.file", {
      dir: w.dir,
      title: "Lost sort",
      description: "",
      cause: "FEAT-2",
      placement: "feature:FEAT-2",
    });
    bug = (filed.result as { id: string }).id;
    const id = Math.floor(Math.random() * 1e9);
    lead.socket.send({ id, method: "knowledge.handIn", params: { card: bug, changes: [DECISION] } });
    expect(await lead.socket.next((f) => f.id === id)).toMatchObject({ ok: true, result: { state: "pending" } });
    // The hand-in as one made before sessions were named: it doesn't say which made it.
    const { from, ...unnamed } = handInOf(bugCard())!;
    expect(from).toEqual(expect.any(String));
    const file = bugFile();
    const waiting = setStatus(withHandIn(bugCard(), unnamed), "Acceptance", "dev-lead", "2026-11-10T12:00:00Z");
    await w.repo.commitOn(feature, (tree) => writeFile(join(tree, file), serializeCard(waiting)), "Fixed");

    const review = [{ id: changeId(DECISION), keep: true }];
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug, review })).toMatchObject({ ok: true });
    expect(git("show", `${feature}:decisions.md`)).toContain("  - Session: Accepted by the user\n");
  });
});

const NOTE_TOO: KnowledgeChange = { kind: "note", topic: "Scroll", note: "The list keeps its place." };
