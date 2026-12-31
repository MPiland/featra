/**
 * BUG-149: a review of a merged story's knowledge that reached only its feature, done again from the folder that is
 * still there: with another choice, or for changes only that folder's card listed. The real services on a real
 * repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  handInOf,
  KNOWLEDGE_INBOX_MESSAGES,
  type Card,
  type KnowledgeChange,
} from "@featra/work-format";
import { KEEP_NOTE, NOTE, PASS } from "./accepted-world.ts";
import { keptFolderWorld } from "./kept-folder-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = keptFolderWorld(m);
const { accept, handsIn, inbox, kept, onFeature } = world;

const LATER = { kind: "note", topic: "Later", note: "Learned after the merge." } satisfies KnowledgeChange;
const REVIEWED = "An earlier review of STORY-1's knowledge was already saved, so this one wasn't used.";
const failing = async () => {
  throw new Error("The disk is away.");
};
const choice = (change: KnowledgeChange, keep: boolean) => ({ id: changeId(change), keep });
const RENAMED = [{ ...choice(LATER, true), fields: { topic: "Renamed" } }];
/** The feature's notes, "" while it has no such file. */
const notes = () => {
  const listed = w.repo.git(w.repo.main, "ls-tree", "--name-only", FEATURE_BRANCH, "NOTES.md").trim();
  return listed ? w.repo.git(w.repo.main, "show", `${FEATURE_BRANCH}:${listed}`) : "";
};
const topics = (card: Card, list: "written" | "pending") =>
  (handInOf(card)?.[list] ?? []).map(({ change }) => (change.kind === "note" ? change.topic : change.kind));
const approve = (review: unknown, write?: () => Promise<void>) => inbox(write).approve(w.repo.main, "STORY-1", review);
/** Both cards are the same, with these notes written and none waiting. */
async function finished(written: string[]) {
  expect(await w.read()).toEqual(onFeature());
  expect([topics(onFeature(), "written"), topics(onFeature(), "pending")]).toEqual([written, []]);
}

describe("an Accept that reached only the feature, done again with another choice", () => {
  const SAVED = ACCEPT_MESSAGES.savedInFeature("STORY-1");

  it("says that the earlier review stands, and the next Accept finishes it", async () => {
    await kept(PASS, world.knowledgeWaits);
    await expect(accept(KEEP_NOTE, failing)).rejects.toThrow(SAVED);
    const tip = m.tip(FEATURE_BRANCH);
    await expect(accept([choice(NOTE, false)])).rejects.toThrow(REVIEWED);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(notes()).toContain(NOTE.note);
    expect(topics(await w.read(), "pending")).toEqual([]);
    await accept();
    expect(onFeature().status).toBe("Done");
    await finished(["Focus"]);
  });

  it("says it for a change that wasn't kept, and is now", async () => {
    await kept(PASS, world.knowledgeWaits);
    await expect(accept([choice(NOTE, false)], failing)).rejects.toThrow(SAVED);
    await expect(accept(KEEP_NOTE)).rejects.toThrow(REVIEWED);
    await accept();
    await finished([]);
  });

  it("is finished by the same choice", async () => {
    await kept(PASS, world.knowledgeWaits);
    await expect(accept(KEEP_NOTE, failing)).rejects.toThrow(SAVED);
    await accept(KEEP_NOTE);
    await finished(["Focus"]);
  });
});

describe("a change handed in after the merge, whose review reached only the feature", () => {
  it.each([
    ["as it was", [choice(LATER, true)], ["Later"]],
    ["renamed", RENAMED, ["Renamed"]],
    ["not kept", [choice(LATER, false)], []],
  ])("is finished by the same Accept, %s", async (_, review, written) => {
    await kept(PASS);
    await handsIn("pending", [LATER]);
    await expect(accept(review, failing)).rejects.toThrow(ACCEPT_MESSAGES.savedInFeature("STORY-1"));
    await accept(review);
    expect(onFeature().status).toBe("Done");
    expect(evidenceState(onFeature()).accepted).toBe(true);
    await finished(written);
    expect(notes().split(LATER.note)).toHaveLength(written.length + 1);
  });

  it.each([
    ["as it was", [choice(LATER, true)], ["Later"]],
    ["renamed", RENAMED, ["Renamed"]],
    ["not kept", [choice(LATER, false)], []],
  ])("is finished by the same Approve in the Inbox, %s", async (_, review, written) => {
    await kept(PASS);
    await handsIn("inbox", [LATER]);
    await expect(approve(review, failing)).rejects.toThrow(KNOWLEDGE_INBOX_MESSAGES.savedInFeature("STORY-1"));
    expect(await approve(review)).toMatchObject({ written: written.length, unfit: 0 });
    await finished(written);
    expect(notes().split(LATER.note)).toHaveLength(written.length + 1);
  });

  it("is finished by the same Dismiss", async () => {
    await kept(PASS);
    await handsIn("inbox", [LATER]);
    await expect(inbox(failing).dismiss(w.repo.main, "STORY-1")).rejects.toThrow("The disk is away.");
    await inbox().dismiss(w.repo.main, "STORY-1");
    await finished([]);
  });

  it("waits again when it is handed in once more after a review that finished", async () => {
    await kept(PASS);
    await handsIn("inbox", [LATER]);
    await approve([choice(LATER, false)]);
    await handsIn("inbox", [LATER]);
    expect(await approve([choice(LATER, true)])).toMatchObject({ written: 1, unfit: 0 });
    await finished(["Later"]);
  });

  it("is finished by the same Approve when it was reviewed once before", async () => {
    await kept(PASS);
    await handsIn("inbox", [LATER]);
    await approve([choice(LATER, false)]);
    await handsIn("inbox", [LATER]);
    await expect(approve(RENAMED, failing)).rejects.toThrow(KNOWLEDGE_INBOX_MESSAGES.savedInFeature("STORY-1"));
    expect(await approve(RENAMED)).toMatchObject({ written: 1, unfit: 0 });
    await finished(["Renamed"]);
  });
});
