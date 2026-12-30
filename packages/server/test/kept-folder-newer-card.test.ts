/**
 * BUG-136: a merged story's folder is still there, and its card on the feature's branch was changed since: the user
 * committed an edit there, a teammate's came in, or a write of Featra's reached only the branch. Accept, Mark done
 * anyway and the Inbox's review keep both cards' changes, or write nothing and say what clashes. The real services on
 * a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  handInOf,
  isMerged,
  KNOWLEDGE_INBOX_MESSAGES,
  MARK_DONE_MESSAGES,
  nextHandIn,
  parseCard,
  serializeCard,
  withHandIn,
  type Card,
  type KnowledgeChange,
} from "@featra/work-format";
import { ACCEPT_KNOWLEDGE_ERRORS } from "../src/knowledge-accept.ts";
import { createKnowledgeInbox, type KnowledgeInboxDeps } from "../src/knowledge-inbox.ts";
import { acceptedWorld, FAIL, KEEP_NOTE, NOTE, PASS } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = acceptedWorld(m);
const { accept, featureFolder, onFeature } = world;
const { mark, view, writes } = markDoneWorld(m);

const git = (...args: string[]): string => w.repo.git(w.repo.main, ...args);
const MINE = "The user's own title";
const failing = async () => {
  throw new Error("The disk is away.");
};
const accepts = (card: Card) => card.history.filter((e) => e.field === "accepted").length;

/** STORY-1 in Acceptance with `checks`, merged on GitHub while its folder stays. `before` runs first. */
async function kept(checks: unknown[], before: () => unknown = () => {}) {
  await world.inAcceptance(checks);
  await before();
  world.lockFolder();
  await world.mergedOnGithub();
  await world.nextPoll();
  expect(m.treeExists()).toBe(true);
  expect(isMerged(onFeature())).toBe(true);
}
/** `change` of the card committed on the feature's branch, by hand. */
async function committed(change: (card: Card) => Card) {
  await w.repo.commitOn(
    FEATURE_BRANCH,
    (tree) => writeFile(w.repo.file(tree, "STORY-1"), serializeCard(change(onFeature()))),
    "Edit the card",
  );
  await w.settle();
}
/** The card's file has another name on the feature's branch. */
async function renamed() {
  await w.repo.commitOn(
    FEATURE_BRANCH,
    async (tree) => {
      const from = w.repo.file(tree, "STORY-1");
      w.repo.git(tree, "mv", from, join(dirname(from), "STORY-1-another-name.md"));
    },
    "Rename the card's file",
  );
  await w.settle();
}
/** The Accept with `review` fails halfway and is done again: the feature's card must stay as the first left it. */
async function twice(review: unknown) {
  await expect(accept(review, failing)).rejects.toThrow(ACCEPT_MESSAGES.savedInFeature("STORY-1"));
  const [first, tip] = [onFeature(), m.tip(FEATURE_BRANCH)];
  expect(evidenceState(first).accepted).toBe(true);
  expect(evidenceState(await w.read()).accepted).toBe(false);
  await accept(review);
  expect(onFeature()).toEqual(first);
  expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  expect(await w.read()).toEqual(first);
  expect(accepts(first)).toBe(1);
  return first;
}
const inbox = (write?: KnowledgeInboxDeps["write"]) =>
  createKnowledgeInbox({
    scan: w.watches.scan,
    read: w.watches.read,
    observe: w.watches.observe,
    allowed: { dirs: () => [], has: () => false, onChange: () => () => {} },
    now: w.clock.now,
    log: (line) => void m.logs.push(line),
    lane: m.lane,
    ...(write ? { write } : {}),
  });
const waits = async () => {
  const pending = [{ id: changeId(NOTE), change: NOTE, markers: [], removed: [] }];
  await w.repo.write(w.tree, withHandIn(await w.read(), nextHandIn(null, "inbox", pending)));
};
/** STORY-1's card files on the feature's branch. */
const files = () =>
  git("ls-tree", "--name-only", FEATURE_BRANCH, ".featra/cards/")
    .split(/\r?\n/)
    .filter((f) => f.includes("STORY-1-") || f.endsWith("STORY-1.md"));

describe("a card committed on the feature's branch while the story's folder is still there", () => {
  it("keeps the edit the user commits as Accept told them to, and the Accept", async () => {
    await kept(PASS);
    const tree = featureFolder();
    await w.repo.write(tree, { ...onFeature(), title: MINE });
    await expect(accept()).rejects.toThrow(ACCEPT_KNOWLEDGE_ERRORS.edited("STORY-1"));
    w.repo.commit(tree, "My title");
    await w.settle();
    await accept();
    expect(onFeature()).toMatchObject({ title: MINE, status: "Done" });
    expect(evidenceState(onFeature()).accepted).toBe(true);
    expect(await w.read()).toEqual(onFeature());
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(onFeature());
  });

  it("keeps it when a merged story is marked done anyway where the feature is checked out", async () => {
    await kept(FAIL);
    await accept();
    const tree = featureFolder();
    await w.repo.write(tree, { ...onFeature(), title: MINE });
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.edited("STORY-1"));
    w.repo.commit(tree, "My title");
    await w.settle();
    await mark();
    expect(onFeature()).toMatchObject({ title: MINE, status: "Done" });
    expect(await w.read()).toEqual(onFeature());
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(onFeature());
    expect(w.repo.git(tree, "status", "--porcelain").trim()).toBe("");
  });

  it("keeps a teammate's edit and one made in the folder", async () => {
    await kept(PASS);
    await committed((card) => ({ ...card, notes: "A teammate's note" }));
    await w.repo.write(w.tree, { ...(await w.read()), title: MINE });
    await w.settle();
    await accept();
    expect(onFeature()).toMatchObject({ title: MINE, notes: "A teammate's note", status: "Done" });
  });

  it("writes nothing when both changed the same, and goes on once they are the same", async () => {
    await kept(PASS);
    await committed((card) => ({ ...card, title: "Theirs" }));
    await w.repo.write(w.tree, { ...(await w.read()), title: MINE });
    await w.settle();
    const [card, tip] = [await w.read(), m.tip(FEATURE_BRANCH)];
    await expect(accept()).rejects.toThrow(
      `STORY-1's title was changed both on this card and in ${FEATURE_BRANCH}, where it is "Theirs". Nothing was accepted. Make both the same, then try again.`,
    );
    expect(await w.read()).toEqual(card);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    await w.repo.write(w.tree, { ...card, title: "Theirs" });
    await w.settle();
    await accept();
    expect(onFeature()).toMatchObject({ title: "Theirs", status: "Done" });
  });

  it("finds the card by its id when its file has another name there", async () => {
    await kept(FAIL);
    await renamed();
    const [file] = files();
    await accept();
    expect(files()).toEqual([file]);
    const there = () => parseCard(git("show", `${FEATURE_BRANCH}:${file}`));
    expect(evidenceState(there()).accepted).toBe(true);
    await mark();
    expect(files()).toEqual([file]);
    expect(there().status).toBe("Done");
    expect(await w.read()).toEqual(there());
  });
});

describe("an Accept that reached the feature but not the folder", () => {
  const REMOVE: KnowledgeChange = { kind: "remove", file: "NOTES.md", entry: "story-1-abcd1234" } as never;

  it("is finished with the note it wrote still on the card", async () => {
    await kept(PASS, world.knowledgeWaits);
    const card = await twice(KEEP_NOTE);
    expect(handInOf(card)?.written).toMatchObject([{ change: NOTE, markers: [expect.any(String)] }]);
  });

  it("is finished when it removed an entry", async () => {
    await kept(PASS, async () => {
      const notes = "# Notes\n\n- **Focus** — It comes back. <!-- featra:story-1-abcd1234 -->\n";
      await w.repo.commitOn(FEATURE_BRANCH, (tree) => writeFile(join(tree, "NOTES.md"), notes), "A note");
      git("push", "-q", "origin", FEATURE_BRANCH);
      const pending = [{ id: changeId(REMOVE), change: REMOVE, markers: [], removed: [] }];
      await w.repo.write(w.tree, withHandIn(await w.read(), nextHandIn(null, "pending", pending)));
    });
    await twice([{ id: changeId(REMOVE), keep: true }]);
    expect(git("show", `${FEATURE_BRANCH}:NOTES.md`)).not.toContain("It comes back");
  });
});

describe("the Inbox's review of a merged story whose folder is still there", () => {
  const saved = KNOWLEDGE_INBOX_MESSAGES.savedInFeature("STORY-1");

  it("says that the folder couldn't be written, and the same Approve finishes it", async () => {
    await kept(PASS, waits);
    await expect(inbox(failing).approve(w.repo.main, "STORY-1", KEEP_NOTE)).rejects.toThrow(
      `${saved} The disk is away.`,
    );
    const tip = m.tip(FEATURE_BRANCH);
    expect(handInOf(onFeature())?.pending).toEqual([]);
    expect(handInOf(await w.read())?.pending).toHaveLength(1);
    expect(await inbox().approve(w.repo.main, "STORY-1", KEEP_NOTE)).toMatchObject({ written: 1, unfit: 0 });
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await w.read()).toEqual(onFeature());
  });

  it("finishes a Dismiss that reached only the feature", async () => {
    await kept(PASS, waits);
    await expect(inbox(failing).dismiss(w.repo.main, "STORY-1")).rejects.toThrow(saved);
    await inbox().dismiss(w.repo.main, "STORY-1");
    expect(handInOf(await w.read())?.pending).toEqual([]);
    expect(await w.read()).toEqual(onFeature());
  });

  it("isn't brought back as waiting by an Accept and Mark done anyway after it", async () => {
    await kept(FAIL, waits);
    await expect(inbox(failing).approve(w.repo.main, "STORY-1", KEEP_NOTE)).rejects.toThrow(saved);
    writes.length = 0;
    await accept();
    await mark();
    expect((await view()).status).toBe("Done");
    expect(handInOf(onFeature())).toMatchObject({ pending: [], written: [{ change: NOTE }] });
    expect(await w.read()).toEqual(onFeature());
  });

  it("keeps what only the folder's card has", async () => {
    await kept(PASS, waits);
    await w.repo.write(w.tree, { ...(await w.read()), title: MINE });
    await w.settle();
    await inbox().approve(w.repo.main, "STORY-1", KEEP_NOTE);
    expect(onFeature().title).toBe(MINE);
    expect((await w.read()).title).toBe(MINE);
  });
});
