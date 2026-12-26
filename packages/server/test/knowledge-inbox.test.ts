/**
 * STORY-99: under Read only, or Propose edits with acceptance off, a story's handed-in knowledge changes wait for the
 * Inbox and hold nothing back; once the story is merged they are one Inbox item, whose Approve writes the kept changes,
 * as reworded, change by change, onto the branch the card is then on (its feature's), and whose Dismiss drops them all.
 * A real git repository with a started feature, the real window and agent sockets, Accept, Merge, card lane,
 * worktrees, work watch and work-format rules; only the Agent SDK, the clock and GitHub (a bare remote) are faked.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeId,
  DEFAULT_CONFIG,
  handInOf,
  isMerged,
  KNOWLEDGE_INBOX_MESSAGES,
  nextHandIn,
  parseCard,
  planHandIn,
  reviewWaits,
  serializeCard,
  setStatus,
  unnumbered,
  withCheckEvidence,
  withHandIn,
  type Inbox,
  type KnowledgeChange,
} from "@featra/work-format";
import { approvedMessage, dismissedMessage } from "../src/knowledge-inbox.ts";
import { handInState } from "../src/knowledge-hand-in.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { bareRemote } from "./bare-remote.ts";
import { cardPath } from "./card-repo.ts";
import type { FakeRun } from "./fake-query.ts";
import { finish } from "./story-lead.ts";
import type { SocketFrame } from "./ws-frames.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let session: Client;
/** STORY-5's session's run. */
let run: FakeRun;
/** STORY-7's session, for Read only. */
let seven: Client;
/** FEAT-2's branch, which STORY-5 merges into. */
let feature = "";
const five = () => join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
const git = (tree: string, ...args: string[]) => w.repo.git(tree, ...args).trim();
const onFeature = (file: string) => git(w.repo.main, "show", `${feature}:${file}`);
/** STORY-5's card as the feature's branch has it. */
const cardOnFeature = () => parseCard(w.repo.show(w.repo.main, feature, "STORY-5"));
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);

async function handIn(changes: readonly KnowledgeChange[], agent = session) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method: "knowledge.handIn", params: { changes } });
  return agent.socket.next((f) => f.id === id);
}
const ask = (method: string, extra: Record<string, unknown> = {}) =>
  w.window.ask(method, { dir: w.dir, id: "STORY-5", ...extra });
/** The Inbox's next push with a knowledge list `match` takes. */
const pushed = (watch: number, match: (inbox: Inbox) => boolean) =>
  w.window.socket.next(
    (f: SocketFrame) => f.event === "inbox.list" && f.watch === watch && match(f.data as Inbox),
  ) as Promise<SocketFrame<Inbox>>;
const changesOf = (inbox: Inbox) => inbox.knowledge?.find((k) => k.card === "STORY-5")?.changes ?? [];
/** What the Inbox lists now, as a new watch is first answered. */
async function listedNow() {
  const id = Math.floor(Math.random() * 1e9);
  w.window.socket.send({ id, method: "inbox.watch", params: { waitMs: 0 } });
  return changesOf((await w.window.socket.next((f) => f.id === id)).result as Inbox);
}

const FIX: KnowledgeChange = { kind: "term", term: "Hand-in", definition: "What a session learned.", fix: true };
const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const REVIEW: KnowledgeChange = { kind: "term", term: "Review", definition: "What the user does in the Inbox." };
const DECISION: KnowledgeChange = {
  kind: "decision",
  decision: "Review in the Inbox",
  why: "Merged work.",
  rejected: [],
};
const WATCH = 777;

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: propose\nrequireAccept: false\n" });
  feature = git(w.repo.main, "for-each-ref", "--format=%(refname:short)", "refs/heads/feature/");
  const lead = await w.agentOf(w.drafter);
  const spawned = await w.spawnAs({ agent: lead }, "STORY-5");
  run = spawned.run;
  session = await w.agentOf(spawned.chat);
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

describe("a merged story's knowledge in the Inbox", () => {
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

  it("isn't an item once Done by the user's Accept, its card's changes not committed in the story's worktree", async () => {
    // The term is dropped again, so the fix no longer fits. The session moves the story on, Verified at its tip, in its
    // worktree's card, not committed, as a session's card edits are; the user accepts it, so it is Done.
    await writeFile(join(five(), "CONTEXT.md"), context);
    git(five(), "commit", "-q", "-am", "Drop the term");
    const config = { ...DEFAULT_CONFIG, requireAccept: false };
    const head = git(five(), "rev-parse", "HEAD");
    const at = "2026-11-10T12:00:00Z";
    const moved = setStatus(await w.card("STORY-5", five()), "Acceptance", "developer", at);
    await w.repo.write(five(), withCheckEvidence(moved, config, { passed: true, acs: [], head }, "system", at));
    expect(await ask("story.accept")).toMatchObject({ ok: true });
    expect((await w.card("STORY-5", five())).status).toBe("Done");
    expect(git(five(), "status", "--porcelain")).toContain(cardPath("STORY-5"));
    expect(await listedNow()).toEqual([]);
    expect(await ask("knowledge.approve", { review: [] })).toMatchObject({
      ok: false,
      error: KNOWLEDGE_INBOX_MESSAGES.gone("STORY-5"),
    });
  });

  it("is one Inbox item once merged, listing each change, its card on the feature's branch", async () => {
    finish(run, "Done.");
    await w.until(async () => (await w.sessions()).find((c) => c.story?.id === "STORY-5")?.running === false);
    // A locked folder (as one in use on Windows is) keeps the story's worktree after the merge: its card is still read
    // from there, yet it has merged, so its knowledge is the Inbox's, on the feature's branch.
    git(w.repo.main, "worktree", "lock", five());
    expect(await ask("story.merge")).toMatchObject({ ok: true });
    expect(existsSync(five())).toBe(true);
    const frame = await pushed(WATCH, (inbox) => changesOf(inbox).length === 3);
    const item = frame.data?.knowledge?.[0];
    expect(item).toMatchObject({ project: w.dir, card: "STORY-5", title: "Spawn five" });
    expect(changesOf(frame.data as Inbox).map((c) => c.change)).toEqual([FIX, NOTE, REVIEW]);
    const merged = cardOnFeature();
    expect(isMerged(merged)).toBe(true);
    expect(merged.status).toBe("Done");
  });

  it("writes on Approve each kept change that fits, as reworded, in one commit; one that doesn't waits on, saying so", async () => {
    // The feature's branch is on GitHub too: Approve's commit leaves it one ahead, and says so.
    const remote = bareRemote(join(w.repo.root, "github.com", "acme", "app.git"));
    git(w.repo.main, "remote", "add", "origin", remote);
    git(w.repo.main, "push", "-q", "origin", feature);
    const tip = git(w.repo.main, "rev-parse", feature);
    const review = [
      { id: changeId(FIX), keep: true },
      { id: changeId(NOTE), keep: true, fields: { note: "Run them one by one." } },
      { id: changeId(REVIEW), keep: false },
    ];
    expect(await ask("knowledge.approve", { review })).toMatchObject({
      ok: true,
      result: { written: 1, unfit: 1, note: SETTLE_NOTES.ahead(feature, 1) },
    });
    expect(git(w.repo.main, "rev-parse", `${feature}~1`)).toBe(tip);
    expect(git(w.repo.main, "log", "-1", "--format=%s", feature)).toBe(approvedMessage("STORY-5"));
    expect(onFeature("NOTES.md")).toContain("- **Unit suites** — Run them one by one.");
    expect(onFeature("CONTEXT.md")).not.toContain("Review");
    expect(onFeature("CONTEXT.md")).not.toContain("Hand-in");
    // No checkout has the feature's branch: the project's own is left as it was.
    expect(await text(w.repo.main, "NOTES.md")).toBeNull();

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
    const left = handInOf(cardOnFeature());
    expect(left?.pending).toEqual([{ id: changeId(FIX), change: FIX, markers: [], problem }]);
    expect(left?.written.map((x) => x.change)).toEqual([{ ...NOTE, note: "Run them one by one." }]);
    const frame = await pushed(WATCH, (inbox) => changesOf(inbox).length === 1);
    expect(changesOf(frame.data as Inbox)).toMatchObject([{ id: changeId(FIX), problem }]);
  });

  it("refuses Approve and Dismiss, by name, while the card has changes not committed where its branch is checked out", async () => {
    const tree = join(w.repo.root, "feature-checkout");
    git(w.repo.main, "worktree", "add", "-q", tree, feature);
    try {
      const tip = git(w.repo.main, "rev-parse", feature);
      const card = join(tree, ...cardPath("STORY-5").split("/"));
      await writeFile(card, `${await readFile(card, "utf8")}\nEdited.\n`);
      expect(await ask("knowledge.approve", { review: [] })).toMatchObject({
        ok: false,
        error: KNOWLEDGE_INBOX_MESSAGES.edited("STORY-5"),
      });
      expect(await ask("knowledge.dismiss")).toMatchObject({
        ok: false,
        error: KNOWLEDGE_INBOX_MESSAGES.edited("STORY-5"),
      });
      expect(git(w.repo.main, "rev-parse", feature)).toBe(tip);
    } finally {
      git(w.repo.main, "worktree", "remove", "--force", tree);
    }
  });

  it("names the folder its branch is checked out in when that is missing (BUG-102)", async () => {
    const tree = join(w.repo.root, "feature-away");
    git(w.repo.main, "worktree", "add", "-q", tree, feature);
    await rm(tree, { recursive: true });
    const error = `The folder ${tree} is missing. Bring it back, or run: git worktree remove "${tree}"`;
    expect(await ask("knowledge.dismiss")).toMatchObject({ ok: false, error });
    git(w.repo.main, "worktree", "remove", tree);
  });

  it("drops what waits on Dismiss, writing no knowledge file, and the item goes", async () => {
    const notes = onFeature("NOTES.md");
    // Dismiss writes no knowledge, so it says nothing of GitHub, and doesn't reach it: nothing is fetched.
    const tracked = `refs/remotes/origin/${feature}`;
    git(w.repo.main, "update-ref", "-d", tracked);
    expect(await ask("knowledge.dismiss")).toMatchObject({ ok: true, result: null });
    expect(git(w.repo.main, "for-each-ref", tracked)).toBe("");
    expect(git(w.repo.main, "log", "-1", "--format=%s", feature)).toBe(dismissedMessage("STORY-5"));
    expect(git(w.repo.main, "show", "--name-only", "--format=", feature)).toMatch(/^\.featra\/cards\/STORY-5-[^\n]*$/);
    expect(onFeature("NOTES.md")).toBe(notes);
    expect(handInOf(cardOnFeature())?.pending).toEqual([]);
    await pushed(WATCH, (inbox) => changesOf(inbox).length === 0);
    expect(await ask("knowledge.approve", { review: [] })).toMatchObject({
      ok: false,
      error: KNOWLEDGE_INBOX_MESSAGES.gone("STORY-5"),
    });
  });

  it("names the user who reviewed it in an entry whose hand-in names no session", async () => {
    // A decision waiting on the merged card as one handed in before sessions were named: it doesn't say which made it.
    const none = { "CONTEXT.md": null, "decisions.md": null, "open-questions.md": null, "NOTES.md": null };
    const planned = planHandIn(none, [DECISION], {
      card: "STORY-5",
      date: "2026-11-10",
      session: "x",
      newId: () => "a",
      adrs: [],
    });
    if (!planned.ok) throw new Error(planned.errors.join("\n"));
    const card = cardOnFeature();
    const waiting = serializeCard(withHandIn(card, nextHandIn(handInOf(card), "inbox", planned.records)));
    const file = cardPath("STORY-5");
    await w.repo.commitOn(feature, (tree) => writeFile(join(tree, file), waiting), "Handed in");
    // The story's worktree, kept after the merge, has the same copy, which the scan reads.
    await writeFile(join(five(), file), waiting);
    await pushed(WATCH, (inbox) => changesOf(inbox).length === 1);

    const review = [{ id: changeId(DECISION), keep: true }];
    expect(await ask("knowledge.approve", { review })).toMatchObject({ ok: true, result: { written: 1, unfit: 0 } });
    expect(onFeature("decisions.md")).toContain("  - Session: Reviewed by the user\n");
  });

  it("is kept for the Inbox under Read only, even with acceptance on", async () => {
    const file = join(w.dir, ".featra", "config.yaml");
    const before = await readFile(file, "utf8");
    try {
      await writeFile(file, "version: 1\nknowledge: read-only\n");
      expect(await handIn([REVIEW], seven)).toMatchObject({ ok: true, result: { state: "inbox", kept: 1 } });
      const tree = join(w.repo.main, ".claude", "worktrees", "STORY-7-spawn-seven");
      expect(handInOf(await w.card("STORY-7", tree))).toMatchObject({ inbox: true, pending: [{ change: REVIEW }] });
    } finally {
      await writeFile(file, before);
    }
  });
});
