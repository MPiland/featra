/**
 * STORY-100 review: a bug in a project that doesn't require Accept (Propose edits with acceptance off) reaches Done on
 * its own once Verified, as a story merges then without Accept; its handed-in knowledge is then one Inbox item, whose
 * Approve writes it onto the feature's branch and whose Dismiss drops it; and once every item is done the feature,
 * held by the bug until then, is approved and merges into main. A real git repository with a started feature, bugs
 * filed through the window socket, the real services, agent socket, card lane and work-format rules; only the Agent SDK
 * and the clock are faked, and the check command is a small Node script of the project.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CANCELLED,
  changeId,
  evidenceState,
  FEATURE_END_MESSAGES,
  type FeatureReview,
  type Inbox,
  type KnowledgeChange,
} from "@featra/work-format";
import { approvedMessage, dismissedMessage } from "../src/knowledge-inbox.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let b: BugBranch;
let lead: Client;
const NOTE: KnowledgeChange = { kind: "note", topic: "Focus", note: "The composer takes focus back after a send." };
const DRAFT: KnowledgeChange = { kind: "note", topic: "Drafts", note: "A draft outlives a reload." };

async function handIn(card: string, change: KnowledgeChange) {
  const id = Math.floor(Math.random() * 1e9);
  lead.socket.send({ id, method: "knowledge.handIn", params: { card, changes: [change] } });
  return lead.socket.next((f) => f.id === id);
}
/** What the Inbox lists of bug `id` now, as a new watch is first answered. */
async function listed(id: string) {
  const ask = Math.floor(Math.random() * 1e9);
  w.window.socket.send({ id: ask, method: "inbox.watch", params: { waitMs: 0 } });
  const inbox = (await w.window.socket.next((f) => f.id === ask)).result as Inbox;
  return inbox.knowledge?.find((k) => k.card === id) ?? null;
}
/** Files bug `title`, hands in `change` for it, and moves it to Acceptance with its fix; its own commit. */
async function fixed(title: string, change: KnowledgeChange, file: string) {
  const bug = await b.fileBug(title);
  expect(await handIn(bug, change)).toMatchObject({ result: { state: "inbox" } });
  await b.commit(`${bug}: Acceptance`, { [file]: "fixed\n" }, [{ id: bug, status: "Acceptance" }]);
  return bug;
}
const subjects = () => b.git("log", "--format=%s", b.feature).split("\n");
/** The subject of the newest commit on the feature's branch that changed card `id`. */
const lastOf = (id: string) => b.git("log", "-1", "--format=%s", b.feature, "--", b.fileOf(id));
/** What the review of FEAT-2 shows now, as a new watch is first answered. */
const featureReview = async () =>
  (await w.window.ask("review.watch", { dir: w.dir, id: "FEAT-2" })).result as FeatureReview;

beforeAll(async () => {
  w = await storyWorld({
    drafted: true,
    config: "knowledge: propose\nrequireAccept: false\nchecksWhere: local\ncheckCommand: node check.cjs\n",
  });
  b = bugBranch(w);
  const counter = checkCounter(w);
  lead = await w.agentOf(w.drafter);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  // The feature's stories are out of the way: its bugs alone hold it.
  const stories = [5, 6, 7, 9, 10, 11, 12, 13].map((n) => ({ id: `STORY-${n}`, status: CANCELLED }));
  await b.commit("Add the check", { "check.cjs": counter.check(), "fixed.txt": "fixed\n" }, stories);
});
afterAll(() => w.close());

describe("a bug with acceptance off", () => {
  let bug = "";

  it("holds its feature's approval until Done, which it reaches on its own once Verified", async () => {
    bug = await fixed("Lost focus", NOTE, "focus.txt");
    const pane = await b.paneOf(bug);
    expect(await w.window.ask("feature.approve", { dir: w.dir, id: "FEAT-2" })).toMatchObject({
      ok: false,
      error: FEATURE_END_MESSAGES.unfinished("FEAT-2", 1),
    });
    expect(await listed(bug)).toBeNull();

    await b.read();
    await w.until(() => b.onBranch(bug).status === "Done");
    expect(evidenceState(b.onBranch(bug))).toMatchObject({ verified: true, accepted: false });
    await w.until(() => pane().status === "Done");
  });

  it("has its knowledge listed in the Inbox once Done, and Approve writes it onto the feature's branch", async () => {
    await b.read();
    await w.until(async () => (await listed(bug)) !== null);
    expect(await listed(bug)).toMatchObject({ card: bug, changes: [{ id: changeId(NOTE) }] });
    const review = [{ id: changeId(NOTE), keep: true }];
    expect(await w.window.ask("knowledge.approve", { dir: w.dir, id: bug, review })).toMatchObject({
      ok: true,
      result: { written: 1, unfit: 0 },
    });
    expect(subjects()).toContain(approvedMessage(bug));
    expect(await listed(bug)).toBeNull();
  });

  it("has its knowledge dropped by Dismiss in the Inbox", async () => {
    const other = await fixed("Lost draft", DRAFT, "draft.txt");
    await b.read();
    await w.until(() => b.onBranch(other).status === "Done");
    await b.read();
    await w.until(async () => (await listed(other)) !== null);
    expect(await listed(other)).toMatchObject({ card: other, changes: [{ id: changeId(DRAFT) }] });
    const dismissed = await w.window.ask("knowledge.dismiss", { dir: w.dir, id: other });
    expect(dismissed, JSON.stringify(dismissed)).toMatchObject({ ok: true });
    expect(lastOf(other)).toBe(dismissedMessage(other));
    expect(await listed(other)).toBeNull();
  });

  it("releases its feature once Done: the feature is approved and merges into main", async () => {
    await b.read();
    // Its checks run at its branch's tip, which the Inbox moved: once they pass there, Approve merges it.
    expect(await w.window.ask("feature.rerunChecks", { dir: w.dir, id: "FEAT-2" })).toMatchObject({ ok: true });
    // Run checks answers at once; the run, and the scan of the Inbox's commit, land after it.
    await w.until(async () => {
      const r = await featureReview();
      return (
        r.approval?.ready === true && r.feature.checks?.running === false && r.feature.checks.last?.passed === true
      );
    });
    expect((await featureReview()).approval).toMatchObject({ step: "approve", ready: true, reason: null });
    expect(await w.window.ask("feature.approve", { dir: w.dir, id: "FEAT-2" })).toMatchObject({ ok: true });
    expect(b.git("show", "main:focus.txt")).toBe("fixed");
    expect(b.git("show", "main:draft.txt")).toBe("fixed");
  });
});
