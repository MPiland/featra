/**
 * STORY-97 review: what a hand-in must hold to, on the real services. A real git repository with a started feature,
 * the real agent socket, card lane, worktrees and work-format rules. Only the Agent SDK, the clock and, where a test
 * says, the disk (a file saved or held open underneath, a card that can't be written) are faked.
 */
import { lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceptKnowledge, handInRule, HAND_IN_TOOL, storyHandIn } from "@featra/work-format";
import { ChatError } from "../src/chat-error.ts";
import { writeAtomic } from "../src/card-actions.ts";
import { REPORT_MESSAGES } from "../src/card-report.ts";
import { HAND_IN_ERRORS } from "../src/knowledge-hand-in.ts";
import { nodeLogFs, type LogFs } from "../src/log-writer.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let story: Awaited<ReturnType<StoryWorld["spawnAs"]>>;
let leadAgent: Client;
let session: Client;
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);
const setting = (knowledge: string) =>
  writeFile(join(w.dir, ".featra", "config.yaml"), `version: 1\nknowledge: ${knowledge}\n`);

/** What the disk does next, armed by a test: a file the user saves just before Featra replaces it, or one held open. */
const disk = { savedUnder: null as { file: string; text: string } | null, busy: null as string | null, card: true };
const fs: LogFs = {
  read: nodeLogFs.read,
  async write(file, next, base) {
    const saved = disk.savedUnder;
    if (saved && file.endsWith(saved.file)) {
      disk.savedUnder = null;
      await writeFile(file, saved.text);
    }
    if (disk.busy && file.endsWith(disk.busy)) {
      disk.busy = null;
      throw new ChatError("Couldn't write decisions.md: another program has it open.");
    }
    return nodeLogFs.write(file, next, base);
  },
};
const writeCard = async (path: string, card: string) => {
  if (!disk.card) throw new Error("disk full");
  await writeAtomic(path, card);
};

async function handIn(agent: Client, params: Record<string, unknown>) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method: "knowledge.handIn", params });
  return agent.socket.next((f) => f.id === id);
}
const notes = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "note", topic: `Note ${from + i}`, note: "Kept." }));
const written = async () => (acceptKnowledge(await w.card("STORY-5", five())) ?? []).flatMap((g) => g.changes);

const linkable = await canLink();

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: edit\n", handIns: { fs, writeCard } });
  leadAgent = await w.agentOf(w.drafter);
  story = await w.spawnAs({ agent: leadAgent }, "STORY-5");
  session = await w.agentOf(story.chat);
});
afterAll(() => w.close());

describe("the list kept on the card", () => {
  it("is read back whole, however many changes it has gathered over hand-ins", async () => {
    expect(await handIn(session, { changes: notes(1, 20) })).toMatchObject({ ok: true, result: { kept: 20 } });
    expect(await handIn(session, { changes: notes(21, 35) })).toMatchObject({ ok: true, result: { kept: 15 } });
    expect((await written()).map((c) => c.text)).toEqual(notes(1, 35).map((n) => `${n.topic} — Kept.`));
  });
});

describe("handing in again", () => {
  it("leaves out an answer, a supersede and a removal it already applied, and changes nothing", async () => {
    const first = [
      { kind: "question", question: "Who merges?", context: "After acceptance." },
      { kind: "decision", decision: "Use a socket", why: "Scoped.", rejected: [] },
    ];
    expect(await handIn(session, { changes: first })).toMatchObject({ ok: true, result: { kept: 2 } });
    const again = [
      { kind: "answer", question: "Who merges?", answer: "The Dev Lead merges", why: "It owns the feature." },
      { kind: "decision", decision: "Use a pipe", why: "Simpler.", rejected: [], supersedes: "Use a socket" },
      { kind: "remove", file: "NOTES.md", entry: "Note 1" },
    ];
    expect(await handIn(session, { changes: again })).toMatchObject({ ok: true, result: { kept: 3 } });
    const before = await Promise.all(["decisions.md", "open-questions.md", "NOTES.md"].map((f) => text(five(), f)));
    const card = await w.card("STORY-5", five());
    expect(await handIn(session, { changes: again })).toMatchObject({
      ok: true,
      result: { files: [], kept: 0, already: again },
    });
    expect(await Promise.all(["decisions.md", "open-questions.md", "NOTES.md"].map((f) => text(five(), f)))).toEqual(
      before,
    );
    expect(await w.card("STORY-5", five())).toEqual(card);
  });
});

describe("a refused write", () => {
  const question = { kind: "question", question: "Who tags releases?", context: "Later." } as const;
  const answer = { kind: "answer", question: "Who tags releases?", answer: "The user tags", why: "Theirs." } as const;

  it("changes nothing when decisions.md is saved underneath an answer, even the question already taken out", async () => {
    expect(await handIn(session, { changes: [question] })).toMatchObject({ ok: true });
    const questions = await text(five(), "open-questions.md");
    const card = await w.card("STORY-5", five());
    const saved = `${await text(five(), "decisions.md")}- The user's own line\n`;
    disk.savedUnder = { file: "decisions.md", text: saved };
    expect(await handIn(session, { changes: [answer] })).toMatchObject({
      ok: false,
      error: HAND_IN_ERRORS.changed("decisions.md"),
    });
    expect(await text(five(), "open-questions.md")).toBe(questions);
    expect(await text(five(), "decisions.md")).toBe(saved);
    expect(await w.card("STORY-5", five())).toEqual(card);
  });

  it("changes nothing when decisions.md is held open, or the card can't be written", async () => {
    const before = await Promise.all(["decisions.md", "open-questions.md"].map((f) => text(five(), f)));
    disk.busy = "decisions.md";
    expect(await handIn(session, { changes: [answer] })).toMatchObject({
      ok: false,
      error: "Couldn't write decisions.md: another program has it open.",
    });
    expect(await Promise.all(["decisions.md", "open-questions.md"].map((f) => text(five(), f)))).toEqual(before);
    disk.card = false;
    try {
      expect(await handIn(session, { changes: [answer] })).toMatchObject({
        ok: false,
        error: REPORT_MESSAGES.saveFailed("disk full"),
      });
    } finally {
      disk.card = true;
    }
    expect(await Promise.all(["decisions.md", "open-questions.md"].map((f) => text(five(), f)))).toEqual(before);
  });
});

describe("where a hand-in writes", () => {
  it("is refused for a card whose branch is checked out, so nothing lands in the feature's checkout or the user's folder", async () => {
    // The user has the feature's branch checked out in the project's folder, so STORY-7, which isn't started, has a
    // working copy there: the feature's checkout, and the user's own folder.
    const feature = w.repo
      .git(w.repo.main, "for-each-ref", "--format=%(refname:short)", "refs/heads/feature/")
      .trim()
      .split("\n")[0]!;
    const home = w.repo.git(w.repo.main, "branch", "--show-current").trim();
    w.repo.git(w.repo.main, "checkout", feature);
    const note = { kind: "note", topic: "Stray", note: "Nowhere to go." };
    try {
      const answered = await handIn(leadAgent, { card: "STORY-7", changes: [note] });
      const trees = w.repo
        .git(w.repo.main, "worktree", "list", "--porcelain")
        .split("\n")
        .flatMap((l) => (l.startsWith("worktree ") ? [l.slice("worktree ".length)] : []));
      expect(trees.length).toBeGreaterThan(1);
      for (const tree of [w.dir, ...trees]) expect((await text(tree, "NOTES.md")) ?? "").not.toContain("Stray");
      // STORY-97 re-review: the refusal now says where the branch is checked out, as a card with none hands in by commit.
      expect(answered).toMatchObject({ ok: false, error: HAND_IN_ERRORS.checkedOut("STORY-7", feature, w.repo.main) });
    } finally {
      w.repo.git(w.repo.main, "checkout", "--force", home);
      await rm(join(w.repo.main, "NOTES.md"), { force: true });
      // The checkout put back the committed settings: Edit again, as the world has it.
      await setting("edit");
    }
  });

  it("finds a knowledge file by its own name whatever its case, and keeps that name", async () => {
    await rm(join(five(), "CONTEXT.md"), { force: true });
    await writeFile(join(five(), "context.md"), "# Context\n\n- **Lane** — One writer.\n");
    const term = { kind: "term", term: "Hand-in", definition: "What a session learned." };
    expect(await handIn(session, { changes: [term] })).toMatchObject({ ok: true, result: { files: ["context.md"] } });
    const names = await readdir(five());
    expect(names).toContain("context.md");
    expect(names).not.toContain("CONTEXT.md");
    expect(await text(five(), "context.md")).toContain("- **Hand-in** — What a session learned.");
  });

  it("finds the ADR folder by its own name whatever its case, and numbers on from the ADRs in it", async () => {
    await mkdir(join(five(), "Docs", "ADR"), { recursive: true });
    await writeFile(join(five(), "Docs", "ADR", "0001-use-a-lane.md"), "# 1. Use a lane\n");
    const adr = { kind: "adr", title: "Hand-ins", context: "C.", decision: "D.", consequences: "E." };
    expect(await handIn(session, { changes: [adr] })).toMatchObject({
      ok: true,
      result: { files: ["Docs/ADR/0002-hand-ins.md"] },
    });
    expect(await readdir(join(five(), "Docs", "ADR"))).toEqual(["0001-use-a-lane.md", "0002-hand-ins.md"]);
  });

  it.skipIf(!linkable)("writes through a link to the file it points to, and keeps the link", async () => {
    await mkdir(join(five(), "docs"), { recursive: true });
    await writeFile(join(five(), "docs", "open-questions.md"), (await text(five(), "open-questions.md")) ?? "");
    await rm(join(five(), "open-questions.md"));
    await symlink(join("docs", "open-questions.md"), join(five(), "open-questions.md"), "file");
    const question = { kind: "question", question: "Who reads the link?", context: "Everyone." };
    expect(await handIn(session, { changes: [question] })).toMatchObject({ ok: true });
    expect((await lstat(join(five(), "open-questions.md"))).isSymbolicLink()).toBe(true);
    expect(await text(join(five(), "docs"), "open-questions.md")).toContain("Who reads the link?");
  });

  it.skipIf(!linkable)(
    "is refused through a link to CLAUDE.md, or out of the project, which stay as they were",
    async () => {
      const outside = join(tmpdir(), `featra-outside-${process.pid}.md`);
      await writeFile(join(five(), "CLAUDE.md"), "# Instructions\n");
      await writeFile(outside, "Not the project's.\n");
      const kept = await text(five(), "NOTES.md");
      const note = { kind: "note", topic: "Through a link", note: "Nowhere it may go." };
      try {
        for (const [target, was] of [
          ["CLAUDE.md", "# Instructions\n"],
          [outside, "Not the project's.\n"],
        ] as const) {
          await rm(join(five(), "NOTES.md"), { force: true });
          await symlink(target, join(five(), "NOTES.md"), "file");
          expect(await handIn(session, { changes: [note] })).toMatchObject({
            ok: false,
            error: HAND_IN_ERRORS.outside("NOTES.md"),
          });
          expect(await readFile(target === outside ? outside : join(five(), target), "utf8")).toBe(was);
        }
      } finally {
        await rm(join(five(), "NOTES.md"), { force: true });
        await rm(join(five(), "CLAUDE.md"), { force: true });
        await rm(outside, { force: true });
        if (kept !== null) await writeFile(join(five(), "NOTES.md"), kept);
      }
    },
  );
});

/** A run's system prompt, as text. */
const prompt = (run: { options: { systemPrompt?: unknown } }) => JSON.stringify(run.options.systemPrompt);

describe("what a session is told", () => {
  it("follows the knowledge setting: Featra writes them, they wait for review, or they wait in the Inbox", async () => {
    expect(prompt(story.run)).toContain(JSON.stringify(handInRule("edit")).slice(1, -1));
    expect(story.run.heard[0]).toContain(storyHandIn("edit"));
    expect(handInRule("edit")).toContain("Featra writes them");

    await setting("propose");
    const nine = await w.spawnAs({ agent: leadAgent }, "STORY-9");
    expect(prompt(nine.run)).toContain(JSON.stringify(handInRule("propose")).slice(1, -1));
    expect(nine.run.heard[0]).toContain(storyHandIn("propose"));
    expect(handInRule("propose")).toContain("they wait for review");

    // A Developer chat that owns no story or bug card has nothing to hand in, so it is told nothing of one.
    const own = (await w.window.ask("chat.start", { dir: w.dir, role: "developer" })).result as { id: string };
    const runs = w.claude.runs.length;
    await w.window.ask("chat.send", { id: own.id, text: "Look around." });
    await w.until(() => (w.claude.runs[runs]?.heard.length ?? 0) === 1);
    expect(prompt(w.claude.runs[runs]!)).toContain("You are a Developer");
    expect(prompt(w.claude.runs[runs]!)).not.toContain(HAND_IN_TOOL);

    // Under Read only no story starts, and a Developer chat that owns no card is told nothing of a hand-in.
    await setting("read-only");
    const dev = (await w.window.ask("chat.start", { dir: w.dir, role: "developer" })).result as { id: string };
    const before = w.claude.runs.length;
    await w.window.ask("chat.send", { id: dev.id, text: "Look around." });
    await w.until(() => (w.claude.runs[before]?.heard.length ?? 0) === 1);
    expect(prompt(w.claude.runs[before]!)).toContain("You are a Developer");
    expect(prompt(w.claude.runs[before]!)).not.toContain(HAND_IN_TOOL);
    // STORY-99 spec change: Read only proposes, so its rule says the changes wait in the Inbox (was: no rule at all).
    expect(handInRule("read-only")).toContain("they wait in the Inbox");
    expect(storyHandIn("read-only")).toContain("they wait in the Inbox");
    await setting("edit");
  });
});

/** Whether this machine lets a test make a file link (Windows needs Developer Mode or an admin). */
async function canLink(): Promise<boolean> {
  const target = join(tmpdir(), `featra-link-${process.pid}.txt`);
  const at = `${target}.link`;
  await writeFile(target, "");
  try {
    await symlink(target, at, "file");
    return true;
  } catch {
    return false;
  } finally {
    await rm(at, { force: true });
    await rm(target, { force: true });
  }
}
