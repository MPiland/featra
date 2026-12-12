/**
 * STORY-99: under Read only, or Propose edits with acceptance off, a story's handed-in knowledge changes wait for the
 * Inbox and hold nothing back; once the story is finished they are one Inbox item, whose Approve writes the kept
 * changes, as reworded, change by change, onto the branch the card is on, and whose Dismiss drops them all. A real git
 * repository with a started feature, the real window and agent sockets, card lane, worktrees, work watch and
 * work-format rules; only the Agent SDK and the clock are faked (story-fixture.ts).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeId,
  handInOf,
  KNOWLEDGE_INBOX_MESSAGES,
  planHandIn,
  reviewWaits,
  setStatus,
  unnumbered,
  type Inbox,
  type KnowledgeChange,
} from "@featra/work-format";
import { approvedMessage, dismissedMessage } from "../src/knowledge-inbox.ts";
import { handInState } from "../src/knowledge-hand-in.ts";
import type { SocketFrame } from "./ws-frames.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let session: Client;
/** STORY-7's session, for Read only. */
let seven: Client;
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const git = (tree: string, ...args: string[]) => w.repo.git(tree, ...args).trim();
const branch = () => git(five(), "branch", "--show-current");
const onBranch = (file: string) => git(w.repo.main, "show", `${branch()}:${file}`);
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);

async function handIn(changes: readonly KnowledgeChange[], agent = session) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method: "knowledge.handIn", params: { changes } });
  return agent.socket.next((f) => f.id === id);
}
const ask = (method: string, review?: unknown) =>
  w.window.ask(method, { dir: w.dir, id: "STORY-5", ...(review === undefined ? {} : { review }) });
/** The Inbox's next push with a knowledge list `match` takes. */
const pushed = (watch: number, match: (inbox: Inbox) => boolean) =>
  w.window.socket.next(
    (f: SocketFrame) => f.event === "inbox.list" && f.watch === watch && match(f.data as Inbox),
  ) as Promise<SocketFrame<Inbox>>;
const changesOf = (inbox: Inbox) => inbox.knowledge?.find((k) => k.card === "STORY-5")?.changes ?? [];

const FIX: KnowledgeChange = { kind: "term", term: "Hand-in", definition: "What a session learned.", fix: true };
const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const REVIEW: KnowledgeChange = { kind: "term", term: "Review", definition: "What the user does in the Inbox." };
const WATCH = 777;

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: propose\nrequireAccept: false\n" });
  const lead = await w.agentOf(w.drafter);
  session = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-5")).chat);
  seven = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-7")).chat);
});
afterAll(() => w.close());

describe("what becomes of a hand-in", () => {
  it("is written under Edit, reviewed at Accept under Propose edits, else kept for the Inbox", () => {
    expect(handInState("edit", true)).toBe("written");
    expect(handInState("edit", false)).toBe("written");
    expect(handInState("propose", true)).toBe("pending");
    expect(handInState("propose", false)).toBe("inbox");
    expect(handInState("read-only", true)).toBe("inbox");
    expect(handInState("read-only", false)).toBe("inbox");
  });
});

describe("a finished story's knowledge in the Inbox", () => {
  let context = "";

  it("waits on the card for the Inbox, writing nothing and holding nothing back", async () => {
    // The session logged the term, then handed in a fix to it.
    context = (await text(five(), "CONTEXT.md")) ?? "";
    await writeFile(join(five(), "CONTEXT.md"), `${context}\n- **Hand-in** — What a session found.\n`);
    git(five(), "add", "CONTEXT.md");
    git(five(), "commit", "-q", "-m", "Log the term");
    expect(await handIn([FIX, NOTE, REVIEW])).toMatchObject({ ok: true, result: { state: "inbox", kept: 3 } });
    const card = await w.card("STORY-5", five());
    expect(handInOf(card)?.pending.map((p) => p.change)).toEqual([FIX, NOTE, REVIEW]);
    expect(handInOf(card)?.inbox).toBe(true);
    expect(reviewWaits(card)).toBe(false);
    expect(await text(five(), "NOTES.md")).toBeNull();
    // Still in progress: not in the Inbox yet.
    w.window.socket.send({ id: WATCH, method: "inbox.watch", params: { waitMs: 0 } });
    const first = await w.window.socket.next((f) => f.id === WATCH);
    expect(changesOf(first.result as Inbox)).toEqual([]);
  });

  it("is one Inbox item once the story is finished, listing each change", async () => {
    // The term is dropped again, so the fix no longer fits; then the story is done.
    await writeFile(join(five(), "CONTEXT.md"), context);
    git(five(), "commit", "-q", "-am", "Drop the term");
    const card = await w.card("STORY-5", five());
    await w.repo.write(five(), setStatus(card, "Done", "developer", "2026-11-10T12:00:00Z"));
    git(five(), "commit", "-q", "-am", "Done");
    const frame = await pushed(WATCH, (inbox) => changesOf(inbox).length === 3);
    const item = frame.data?.knowledge?.[0];
    expect(item).toMatchObject({ project: w.dir, card: "STORY-5", title: "Spawn five" });
    expect(changesOf(frame.data as Inbox).map((c) => c.change)).toEqual([FIX, NOTE, REVIEW]);
  });

  it("writes on Approve each kept change that fits, as reworded, in one commit; one that doesn't waits on, saying so", async () => {
    const tip = git(w.repo.main, "rev-parse", branch());
    const review = [
      { id: changeId(FIX), keep: true },
      { id: changeId(NOTE), keep: true, fields: { note: "Run them one by one." } },
      { id: changeId(REVIEW), keep: false },
    ];
    expect(await ask("knowledge.approve", review)).toMatchObject({ ok: true, result: { written: 1, unfit: 1 } });
    expect(git(w.repo.main, "rev-parse", `${branch()}~1`)).toBe(tip);
    expect(git(w.repo.main, "log", "-1", "--format=%s", branch())).toBe(approvedMessage("STORY-5"));
    expect(onBranch("NOTES.md")).toContain("- **Unit suites** — Run them one by one.");
    expect(onBranch("CONTEXT.md")).not.toContain("Review");
    expect(onBranch("CONTEXT.md")).not.toContain("Hand-in");
    // The story's checkout has the branch: it is moved on to the commit.
    expect(await text(five(), "NOTES.md")).toContain("Run them one by one.");

    const unfit = planHandIn(
      { "CONTEXT.md": context, "decisions.md": null, "open-questions.md": null, "NOTES.md": null },
      [FIX],
      {
        card: "STORY-5",
        date: "2026-11-10",
        session: "x",
        newId: () => "a",
        adrs: [],
      },
    );
    const problem = unfit.ok ? "" : unnumbered(unfit.errors[0] ?? "");
    expect(problem).not.toBe("");
    const left = handInOf(await w.card("STORY-5", five()));
    expect(left?.pending).toEqual([{ id: changeId(FIX), change: FIX, markers: [], problem }]);
    expect(left?.written.map((x) => x.change)).toEqual([{ ...NOTE, note: "Run them one by one." }]);
    const frame = await pushed(WATCH, (inbox) => changesOf(inbox).length === 1);
    expect(changesOf(frame.data as Inbox)).toMatchObject([{ id: changeId(FIX), problem }]);
  });

  it("drops what waits on Dismiss, writing no knowledge file, and the item goes", async () => {
    const notes = onBranch("NOTES.md");
    expect(await ask("knowledge.dismiss")).toMatchObject({ ok: true, result: null });
    expect(git(w.repo.main, "log", "-1", "--format=%s", branch())).toBe(dismissedMessage("STORY-5"));
    expect(git(w.repo.main, "show", "--name-only", "--format=", branch())).toMatch(/^\.featra\/cards\/STORY-5-[^\n]*$/);
    expect(onBranch("NOTES.md")).toBe(notes);
    expect(handInOf(await w.card("STORY-5", five()))?.pending).toEqual([]);
    await pushed(WATCH, (inbox) => changesOf(inbox).length === 0);
    expect(await ask("knowledge.approve", [])).toMatchObject({
      ok: false,
      error: KNOWLEDGE_INBOX_MESSAGES.gone("STORY-5"),
    });
  });

  it("is kept for the Inbox under Read only, even with acceptance on", async () => {
    await writeFile(join(w.dir, ".featra", "config.yaml"), "version: 1\nknowledge: read-only\n");
    expect(await handIn([REVIEW], seven)).toMatchObject({ ok: true, result: { state: "inbox", kept: 1 } });
    const tree = join(w.repo.main, ".claude", "worktrees", "STORY-7-spawn-seven");
    expect(handInOf(await w.card("STORY-7", tree))).toMatchObject({ inbox: true, pending: [{ change: REVIEW }] });
  });
});
