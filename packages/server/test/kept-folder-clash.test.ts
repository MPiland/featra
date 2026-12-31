/**
 * BUG-149: the two cards of a merged story whose folder is still there, changed in ways that had no way out in Featra:
 * the feature's card is at an earlier stage, or a half-saved review was followed by new knowledge or other choices.
 * The real services on a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  handInOf,
  KNOWLEDGE_INBOX_MESSAGES,
  KNOWLEDGE_REVIEW_MESSAGES,
  setStatus,
  withHandIn,
  type Card,
  type KnowledgeChange,
} from "@featra/work-format";
import { KEEP_NOTE, NOTE, PASS, FAIL } from "./accepted-world.ts";
import { keptFolderWorld } from "./kept-folder-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { mergedInReviewWorld } from "./merged-in-review-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = keptFolderWorld(m);
const { accept, committed, handsIn, inbox, kept, onFeature } = world;
const { clear, merged, move } = mergedInReviewWorld(m);
const { mark } = markDoneWorld(m);

const LATER = { kind: "note", topic: "Later", note: "Learned after the Accept." } satisfies KnowledgeChange;
const THEIRS = { kind: "note", topic: "Theirs", note: "A teammate handed it in." } satisfies KnowledgeChange;
const failing = async () => {
  throw new Error("The disk is away.");
};
const choice = (change: KnowledgeChange, keep: boolean) => ({ id: changeId(change), keep });
const notes = () => w.repo.git(w.repo.main, "show", `${FEATURE_BRANCH}:NOTES.md`);
const topics = (card: Card, list: "written" | "pending") =>
  (handInOf(card)?.[list] ?? []).map(({ change }) => (change.kind === "note" ? change.topic : change.kind));
const back = (stage: string) => (card: Card) => setStatus(card, stage, "user", w.clock.now().toISOString());
const approve = (review: unknown, write?: () => Promise<void>) => inbox(write).approve(w.repo.main, "STORY-1", review);
/** Both cards are the same, as every step that was finished leaves them. */
const same = async () => expect(await w.read()).toEqual(onFeature());

describe("a merged story whose card in the feature is at an earlier stage", () => {
  it.each(["In Progress", "New"])("is moved on from In Review while it is %s there", async (stage) => {
    await merged(true);
    await committed((card) => ({ ...card, status: stage, notes: "Theirs" }));
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    expect(onFeature()).toMatchObject({ status: "Acceptance", notes: "Theirs" });
    await same();
    await accept();
    expect(onFeature().status).toBe("Done");
    await same();
  });

  it("is moved on by clearing its design review", async () => {
    await merged(true, "waiting");
    await committed(back("In Progress"));
    await clear();
    expect(onFeature().status).toBe("Acceptance");
    await same();
  });

  it("is accepted", async () => {
    await kept(PASS);
    await committed(back("In Progress"));
    await accept();
    expect(onFeature().status).toBe("Done");
    expect(evidenceState(onFeature()).accepted).toBe(true);
    await same();
  });

  it("is marked done anyway", async () => {
    await kept(FAIL);
    await accept();
    await committed(back("In Review"));
    await mark();
    expect(onFeature().status).toBe("Done");
    await same();
  });

  it("keeps its stage when its knowledge is reviewed in the Inbox", async () => {
    await kept(PASS, () => handsIn("inbox", [NOTE]));
    await committed(back("In Progress"));
    await approve(KEEP_NOTE);
    expect(onFeature().status).toBe("Acceptance");
    await same();
  });

  it.each([
    ["by hand", (card: Card) => ({ ...card, status: "Cancelled" })],
    ["with its history", back("Cancelled")],
  ])("says what to do when it was cancelled there %s, and that works", async (_, cancelled) => {
    await merged(true);
    await committed(cancelled);
    const [card, tip] = [await w.read(), m.tip(FEATURE_BRANCH)];
    const clash = `STORY-1's stage was changed both on this card and in ${FEATURE_BRANCH}, where it is "Cancelled". Nothing was moved. Set this card to Cancelled and back to In Review, then try again.`;
    expect(await move()).toMatchObject({ ok: false, error: clash });
    expect([await w.read(), m.tip(FEATURE_BRANCH)]).toEqual([card, tip]);
    expect(await move("Cancelled")).toMatchObject({ ok: true, view: { status: "Cancelled" } });
    expect(await move("In Review")).toMatchObject({ ok: true, view: { status: "In Review" } });
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    await same();
    await accept();
    expect(onFeature().status).toBe("Done");
    await same();
  });

  it("is moved from Cancelled straight to Acceptance when it was cancelled there", async () => {
    await merged(true);
    await committed(back("Cancelled"));
    expect(await move("Cancelled")).toMatchObject({ ok: true });
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    await same();
  });

  it("is accepted from Acceptance by the same steps when it was cancelled there", async () => {
    await kept(PASS);
    await committed(back("Cancelled"));
    const tip = m.tip(FEATURE_BRANCH);
    await expect(accept()).rejects.toThrow(
      "Nothing was accepted. Set this card to Cancelled and back to Acceptance, then try again.",
    );
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await move("Cancelled")).toMatchObject({ ok: true });
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    await accept();
    expect(onFeature().status).toBe("Done");
    await same();
  });

  it("isn't moved again when it is cancelled there once more after that", async () => {
    await merged(true);
    await committed(back("Cancelled"));
    await move("Cancelled");
    await move("In Review");
    await move();
    w.clock.advance(1000);
    await committed(back("Cancelled"));
    await expect(accept()).rejects.toThrow("Set this card to Cancelled and back to Acceptance, then try again.");
    expect(onFeature().status).toBe("Cancelled");
  });
});

describe("knowledge handed in after an Accept that reached only the feature", () => {
  it.each([
    ["on its own", [LATER]],
    ["with what was accepted already", [NOTE, LATER]],
  ])("is reviewed and accepted, handed in %s", async (_, changes) => {
    await kept(PASS, world.knowledgeWaits);
    await expect(accept(KEEP_NOTE, failing)).rejects.toThrow(ACCEPT_MESSAGES.savedInFeature("STORY-1"));
    await handsIn("pending", changes);
    const tip = m.tip(FEATURE_BRANCH);
    await expect(accept()).rejects.toThrow(KNOWLEDGE_REVIEW_MESSAGES.needed);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    await accept(changes.map((c) => choice(c, true)));
    expect([topics(onFeature(), "written"), topics(onFeature(), "pending")]).toEqual([["Focus", "Later"], []]);
    expect(notes()).toContain(LATER.note);
    expect(notes().split(NOTE.note)).toHaveLength(2);
    expect(onFeature().status).toBe("Done");
    expect(onFeature().history.filter((e) => e.field === "accepted")).toHaveLength(1);
    await same();
  });

  it("is listed on the card when it was handed in on the feature's, and then accepted", async () => {
    await kept(PASS, world.knowledgeWaits);
    await committed((card) => {
      const stored = handInOf(card)!;
      const theirs = { id: changeId(THEIRS), change: THEIRS, markers: [] };
      return withHandIn(card, { ...stored, pending: [...stored.pending, theirs] });
    });
    await expect(accept(KEEP_NOTE)).rejects.toThrow(KNOWLEDGE_REVIEW_MESSAGES.stale);
    expect(topics(await w.read(), "pending")).toEqual(["Focus", "Theirs"]);
    await accept([...KEEP_NOTE, choice(THEIRS, true)]);
    expect(topics(onFeature(), "written")).toEqual(["Focus", "Theirs"]);
    expect(onFeature().status).toBe("Done");
    await same();
  });

  it("is left out when the user doesn't keep it", async () => {
    await kept(PASS, world.knowledgeWaits);
    await expect(accept(KEEP_NOTE, failing)).rejects.toThrow(ACCEPT_MESSAGES.savedInFeature("STORY-1"));
    await handsIn("pending", [LATER]);
    await accept([choice(LATER, false)]);
    expect([topics(onFeature(), "written"), topics(onFeature(), "pending")]).toEqual([["Focus"], []]);
    expect(notes()).not.toContain(LATER.note);
    await same();
  });
});

describe("the Inbox's review of knowledge that the feature's card has otherwise", () => {
  const SAVED = KNOWLEDGE_INBOX_MESSAGES.savedInFeature("STORY-1");

  it("takes what was handed in after a review that reached only the feature", async () => {
    await kept(PASS, () => handsIn("inbox", [NOTE]));
    await expect(approve(KEEP_NOTE, failing)).rejects.toThrow(SAVED);
    await handsIn("inbox", [LATER]);
    expect(await approve([choice(LATER, true)])).toMatchObject({ written: 1, unfit: 0 });
    expect(notes()).toContain(LATER.note);
    expect(topics(onFeature(), "pending")).toEqual([]);
    await same();
  });

  it("says that an earlier review stands when the user now chooses otherwise", async () => {
    await kept(PASS, () => handsIn("inbox", [NOTE]));
    await expect(approve(KEEP_NOTE, failing)).rejects.toThrow(SAVED);
    await expect(approve([choice(NOTE, false)])).rejects.toThrow(
      "An earlier review of STORY-1's knowledge was already saved, so this one wasn't used.",
    );
    expect(topics(onFeature(), "written")).toEqual(["Focus"]);
    await same();
  });

  it("isn't used for a change the user hasn't seen, and lists it", async () => {
    await kept(PASS, () => handsIn("inbox", [NOTE]));
    await committed((card) => {
      const stored = handInOf(card)!;
      const theirs = { id: changeId(THEIRS), change: THEIRS, markers: [] };
      return withHandIn(card, { ...stored, pending: [...stored.pending, theirs] });
    });
    const unseen = KNOWLEDGE_REVIEW_MESSAGES.stale;
    await expect(approve(KEEP_NOTE)).rejects.toThrow(unseen);
    expect(topics(await w.read(), "pending")).toEqual(["Focus", "Theirs"]);
    expect(await approve([...KEEP_NOTE, choice(THEIRS, false)])).toMatchObject({ written: 1, unfit: 0 });
    expect(topics(onFeature(), "written")).toEqual(["Focus"]);
    await same();
  });

  it("doesn't dismiss a change the user hasn't seen, and lists it", async () => {
    await kept(PASS, () => handsIn("inbox", [NOTE]));
    await committed((card) => {
      const stored = handInOf(card)!;
      return withHandIn(card, { ...stored, pending: [{ id: changeId(THEIRS), change: THEIRS, markers: [] }] });
    });
    await expect(inbox().dismiss(w.repo.main, "STORY-1")).rejects.toThrow(KNOWLEDGE_REVIEW_MESSAGES.stale);
    expect(topics(await w.read(), "pending")).toEqual(["Theirs"]);
    await inbox().dismiss(w.repo.main, "STORY-1");
    expect(topics(onFeature(), "pending")).toEqual([]);
    await same();
  });
});
