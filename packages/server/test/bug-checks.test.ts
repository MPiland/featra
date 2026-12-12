/**
 * STORY-100: a bug earns its evidence like a story. Its fix is on its feature's branch, which nobody has checked out,
 * and the project's checks run there at the bug's own commit (the newest that changes more than cards) in a temporary
 * checkout. A failure shows on the card with Run checks; a passing run makes it Verified; Accept then moves it to Done.
 * The knowledge commit Accept makes is a new own commit: its Verified is withdrawn and the checks run again, and the
 * commit that records a bug's evidence runs nothing. A real git repository with a started feature, a bug filed through
 * the window socket, the real services, agent socket, card lane and work-format rules; only the Agent SDK and the clock
 * are faked, and the check command is a small Node script of the project.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeId,
  checksRecordedMessage,
  evidenceState,
  handInOf,
  parseCard,
  serializeCard,
  setStatus,
  type CardView,
  type Inbox,
  type KnowledgeChange,
} from "@featra/work-format";
import { acceptKnowledgeMessage } from "../src/knowledge-accept.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let lead: Client;
let feature = "";
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
const runsLog = () => join(w.repo.root, "runs.log");
/** How many times the check command has run. */
const runs = async () => (await readFile(runsLog(), "utf8").catch(() => "")).split("\n").filter(Boolean).length;

/** The project's check: it fails until the fix is in, and counts its runs outside the checkout it runs in. */
const check = () => `const fs = require("fs");
fs.appendFileSync(${JSON.stringify(runsLog())}, "x\\n");
if (!fs.existsSync("fixed.txt")) { console.log("still loses focus"); process.exit(1); }
`;

/** The card file of bug `id` on the feature's branch. */
const fileOf = (id: string) =>
  `.featra/cards/${
    git("ls-tree", "--name-only", `${feature}:.featra/cards`)
      .split("\n")
      .find((n) => n.startsWith(`${id}-`)) ?? ""
  }`;
const onBranch = (id: string) => parseCard(git("show", `${feature}:${fileOf(id)}`));

/** Commits `files` (and the bug's card, when given) on the feature's branch, where nobody has it checked out. */
async function commit(message: string, files: Record<string, string>, card?: { id: string; status: string }) {
  const path = card ? fileOf(card.id) : "";
  const moved = card ? setStatus(onBranch(card.id), card.status, "dev-lead", "2026-11-10T12:00:00Z") : null;
  await w.repo.commitOn(
    feature,
    async (tree) => {
      for (const [name, text] of Object.entries(files)) await writeFile(join(tree, name), text);
      if (moved) await writeFile(join(tree, path), serializeCard(moved));
    },
    message,
  );
  return git("rev-parse", feature);
}

async function fileBug(title: string) {
  const filed = await w.window.ask("bug.file", {
    dir: w.dir,
    title,
    description: "",
    cause: "FEAT-2",
    placement: "feature:FEAT-2",
  });
  return (filed.result as { id: string }).id;
}

/** The card pane's watch of bug `id`: what it was last pushed. */
async function paneOf(id: string) {
  const answered = await w.window.ask("card.watch", { dir: w.dir, id });
  const watch = answered.id as number;
  return () =>
    w.window.socket.frames
      .filter((f) => f.event === "card.view" && f.watch === watch)
      .map((f) => f.data as CardView)
      .at(-1) ?? (answered.result as CardView);
}

/** Featra reads the project again, as a file watcher would make it on a new commit. */
const read = () => w.window.ask("checks.load", { dir: w.dir });

const NOTE: KnowledgeChange = { kind: "note", topic: "Focus", note: "The composer takes focus back after a send." };

beforeAll(async () => {
  w = await storyWorld({
    drafted: true,
    config: "knowledge: propose\nchecksWhere: local\ncheckCommand: node check.cjs\n",
  });
  feature = git("for-each-ref", "--format=%(refname:short)", "refs/heads/feature/").split("\n")[0]!;
  lead = await w.agentOf(w.drafter);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
});
afterAll(() => w.close());

describe("a bug in Acceptance on a branch nobody has checked out", () => {
  let bug = "";
  let tried = "";
  let pane: () => CardView;

  it("is checked at its own commit, and a failure shows on its card with Run checks", async () => {
    bug = await fileBug("Lost focus");
    tried = await commit("Try a fix", { "check.cjs": check() });
    await commit(`${bug}: Acceptance`, {}, { id: bug, status: "Acceptance" });
    pane = await paneOf(bug);
    await read();

    await w.until(() => pane().checks?.last !== null && pane().checks?.last !== undefined);
    expect(pane().checks?.last).toMatchObject({ passed: false, output: expect.stringContaining("still loses focus") });
    // The card can't be edited here, yet its checks run and their gap offers Run checks, as a story's does.
    expect(pane().readOnly).toEqual(expect.any(String));
    expect(pane().gaps.find((g) => g.step === "verified")?.action).toBe("run-checks");

    // The verdict is recorded on the branch by its own commit, which changes the card alone.
    await w.until(() => evidenceState(onBranch(bug)).checkedHead === tried);
    expect(evidenceState(onBranch(bug)).verified).toBe(false);
    expect(git("log", "-1", "--format=%s", feature)).toBe(checksRecordedMessage(bug));
    expect(git("diff", "--name-only", `${feature}~1`, feature)).toBe(fileOf(bug));
    expect(await runs()).toBe(1);
  });

  it("runs nothing again for a commit that changes cards alone, nor for the one recording its evidence", async () => {
    const other = await fileBug("Lost scroll");
    await read();
    await w.until(() => git("log", "-1", "--format=%s", feature) !== checksRecordedMessage(bug));
    expect(evidenceState(onBranch(bug)).checkedHead).toBe(tried);
    expect(onBranch(other).status).not.toBe("Acceptance");
    expect(await runs()).toBe(1);
  });

  it("runs again on Run checks", async () => {
    expect(await w.window.ask("story.rerunChecks", { dir: w.dir, id: bug })).toMatchObject({ ok: true });
    expect(await runs()).toBe(2);
    expect(pane().checks?.last?.passed).toBe(false);
  });

  it("is Verified once its fix is in, at the new own commit", async () => {
    const fixed = await commit("Fix focus", { "fixed.txt": "fixed\n" });
    await read();
    await w.until(() => evidenceState(onBranch(bug)).verified);
    expect(evidenceState(onBranch(bug)).checkedHead).toBe(fixed);
    await w.until(() => pane().checks?.last?.passed === true);
    expect(pane().gaps.find((g) => g.step === "verified")).toBeUndefined();
    expect(await runs()).toBe(3);
  });

  it("moves to Done on Accept, and holds the feature's approval no more", async () => {
    expect(pane().gaps.find((g) => g.step === "accepted")?.action).toBe("accept");
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug })).toMatchObject({ ok: true });
    const done = onBranch(bug);
    expect(evidenceState(done).accepted).toBe(true);
    expect(done.status).toBe("Done");
    expect(await runs()).toBe(3);
  });
});

describe("a bug whose Accept writes knowledge", () => {
  it("has its Verified withdrawn by the knowledge commit, is checked again there, and then moves to Done", async () => {
    const bug = await fileBug("Lost sort");
    const id = Math.floor(Math.random() * 1e9);
    lead.socket.send({ id, method: "knowledge.handIn", params: { card: bug, changes: [NOTE] } });
    expect(await lead.socket.next((f) => f.id === id)).toMatchObject({ ok: true, result: { state: "pending" } });
    const own = await commit(`${bug}: Acceptance`, { "sort.txt": "sorted\n" }, { id: bug, status: "Acceptance" });
    const pane = await paneOf(bug);
    await read();
    await w.until(() => evidenceState(onBranch(bug)).verified);
    expect(evidenceState(onBranch(bug)).checkedHead).toBe(own);
    const before = await runs();

    const review = [{ id: changeId(NOTE), keep: true }];
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug, review })).toMatchObject({ ok: true });
    const knowledge = git("log", "--format=%H %s", feature)
      .split("\n")
      .find((l) => l.endsWith(acceptKnowledgeMessage(bug)))!
      .split(" ")[0]!;
    // Accepted, but not verified at the knowledge commit: it waits in Acceptance until the checks pass there.
    const accepted = parseCard(git("show", `${knowledge}:${fileOf(bug)}`));
    expect(evidenceState(accepted).accepted).toBe(true);
    expect(evidenceState(accepted).verified).toBe(false);
    expect(accepted.status).toBe("Acceptance");
    expect(handInOf(accepted)?.pending).toEqual([]);

    await read();
    await w.until(() => onBranch(bug).status === "Done");
    expect(evidenceState(onBranch(bug))).toMatchObject({ verified: true, checkedHead: knowledge, accepted: true });
    expect(await runs()).toBe(before + 1);
    await w.until(() => pane().status === "Done");
  });
});

/** What the Inbox lists of bug `id` now, as a new watch is first answered. */
async function listed(id: string) {
  const ask = Math.floor(Math.random() * 1e9);
  w.window.socket.send({ id: ask, method: "inbox.watch", params: { waitMs: 0 } });
  const inbox = (await w.window.socket.next((f) => f.id === ask)).result as Inbox;
  return inbox.knowledge?.find((k) => k.card === id) ?? null;
}

describe("a bug's knowledge under Read only", () => {
  it("waits on its card while it is in Acceptance, and is an Inbox item once it is done", async () => {
    await writeFile(
      join(w.dir, ".featra", "config.yaml"),
      "version: 1\nknowledge: read-only\nchecksWhere: local\ncheckCommand: node check.cjs\n",
    );
    const bug = await fileBug("Lost draft");
    const id = Math.floor(Math.random() * 1e9);
    lead.socket.send({ id, method: "knowledge.handIn", params: { card: bug, changes: [DRAFT] } });
    expect(await lead.socket.next((f) => f.id === id)).toMatchObject({ ok: true, result: { state: "inbox" } });
    await commit(`${bug}: Acceptance`, { "draft.txt": "kept\n" }, { id: bug, status: "Acceptance" });
    const pane = await paneOf(bug);
    await read();
    await w.until(() => evidenceState(onBranch(bug)).verified);
    expect(pane().inboxWaits).toBe(1);
    expect(await listed(bug)).toBeNull();

    // Accept writes nothing under Read only: the bug is Done at once, and its changes are the Inbox's.
    const tip = git("rev-parse", feature);
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug })).toMatchObject({ ok: true });
    expect(onBranch(bug).status).toBe("Done");
    expect(git("diff", "--name-only", tip, feature)).toBe(fileOf(bug));
    expect(await listed(bug)).toMatchObject({ card: bug, changes: [{ id: changeId(DRAFT) }] });
  });
});

const DRAFT: KnowledgeChange = { kind: "note", topic: "Drafts", note: "A draft outlives a reload." };
