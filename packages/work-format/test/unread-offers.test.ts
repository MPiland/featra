/**
 * BUG-157: a card whose owner's copy can't be read is only shown. Every offer the card pane and the Work list make is
 * built once for the card as its owner has it and once for the same card unread: the first has the offer, the second
 * none. What the card only says stays: its checks, PR, hold and UAT. The rules are real; only the cards are built here.
 */
import { describe, expect, it } from "vitest";
import {
  ABANDON_MESSAGES,
  abandonRefusal,
  buildCardView,
  buildWorkList,
  heldStory,
  MAIN,
  normalizeCardView,
  normalizeWorkList,
  planDraft,
  type Card,
  type CardChecks,
  type CardPr,
  type CardView,
  type OwnedCard,
  type OwnerLocation,
  type ProjectConfig,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";
import { done, ID, on, ready, run } from "./uat-back-fixtures.ts";

const TREE: OwnerLocation = { kind: "worktree", branch: "claude/story-1-x", path: "/wt/story-1" };
const BRANCH: OwnerLocation = { kind: "feature", branch: "feature/1-x" };
const owned = (card: Card, owner: OwnerLocation, lost: boolean): OwnedCard => ({
  card,
  owner,
  shownFrom: owner,
  path: `.featra/cards/${card.id}.md`,
  ...(lost ? { ownerUnread: true as const, lost: "folder" as const } : {}),
});
const auto: ProjectConfig = { ...config, autoMerge: true };

const inStage = (stage: string) => moves(story("STORY-1", "FEAT-1"), [1, stage]);
const waiting = (): Card => ({
  ...inStage("Acceptance"),
  acs: [{ text: "It works", done: true, test: null }],
});
const drafted = (): Card => {
  const plan = planDraft(
    {
      feature: { title: "Shaping", description: "Talk it through." },
      stories: [
        { id: null, title: "Draft it", story: "As a user, I draft.", criteria: ["It shows"], tasks: ["Build"] },
      ],
    },
    { cards: [], config, chat: "chat-1", at: at(0) },
  );
  if (!plan.ok) throw new Error(plan.error);
  const card = plan.value.writes.map((w) => w.card).find((c) => c.type === "feature");
  if (!card) throw new Error("no feature");
  return card;
};

const checks = { state: "passed" } as unknown as CardChecks;
const pr = { status: null, create: true, opening: false } as unknown as CardPr;
const view = (card: Card, owner: OwnerLocation, lost: boolean, writable: boolean) =>
  normalizeCardView(
    buildCardView(owned(card, owner, lost), writable && !lost, { config: auto, cards: [card] }, checks, pr),
  );

/** What a card view says; whatever else it has is an offer, or what one acts on. */
const SAYS: ReadonlySet<string> = new Set([
  "id",
  "type",
  "title",
  "status",
  "statusOptions",
  "parent",
  "parentOptions",
  "description",
  "evidence",
  "ladder",
  "gaps",
  "acs",
  "tasks",
  "notes",
  "pr",
  "stories",
  "owner",
  "readOnly",
  "unread",
  "merged",
  "mergedInto",
  "notMerged",
  "checks",
  "prState",
  "held",
  "uat",
]);
const offers = (v: CardView | null) => Object.keys(v ?? {}).filter((k) => !SAYS.has(k));

const CASES: [string, () => Card, OwnerLocation, boolean, keyof CardView][] = [
  ["Start on an approved feature", () => feature("FEAT-1", "approved"), BRANCH, false, "startable"],
  ["a draft's Approve, Reject and Send back", drafted, MAIN, true, "draftChat"],
  ["Abandon on a story on its feature's branch", () => inStage("Ready"), BRANCH, false, "abandonable"],
  ["Abandon on a story in its worktree", () => inStage("In Progress"), TREE, true, "abandonable"],

  ["Accept", waiting, TREE, true, "awaiting"],
];

describe("an unread card's pane", () => {
  it.each(CASES)("doesn't offer %s", (_what, make, owner, writable, offer) => {
    const card = make();
    expect(offers(view(card, owner, false, writable))).toContain(offer);
    const unread = view(card, owner, true, writable);
    expect(offers(unread)).toEqual([]);
    expect(unread).toMatchObject({ title: card.title, status: card.status, unread: true });
  });

  it("has no other stage or parent to choose, and no gap with an action", () => {
    const card = waiting();
    const before = view(card, TREE, false, true);
    expect(before?.statusOptions.length).toBeGreaterThan(1);
    expect(before?.gaps.some((g) => g.action !== null)).toBe(true);
    const unread = view(card, TREE, true, true);
    expect(unread?.statusOptions.map((o) => o.value)).toEqual(["Acceptance"]);
    expect(unread?.parentOptions).toEqual([]);
    expect(unread?.gaps.length).toBe(before?.gaps.length);
    expect(unread?.gaps.filter((g) => g.action !== null)).toEqual([]);
  });

  it("still says how its checks and PR stand, without Create PR", () => {
    const card = inStage("In Review");
    const before = view(card, TREE, false, true);
    expect(before?.prState?.create).toBe(true);
    const unread = view(card, TREE, true, true);
    expect(unread?.checks).toEqual(before?.checks);
    expect(unread?.checks).toBeDefined();
    expect(unread?.prState).toEqual({ ...before?.prState, create: false });
  });

  it("still says that it is held, and doesn't offer Hold", () => {
    const card = inStage("In Review");
    const held = heldStory(card, true, "user", at(9));
    expect(view(card, TREE, false, true)?.held).toBe(false);
    expect(view(card, TREE, true, true)).not.toHaveProperty("held");
    expect(view(held, TREE, true, true)?.held).toBe(true);
  });
});

/** The list with every copy unread (`lost`), or none; `canEdit` is what the server says of each. */
const list = (cards: [Card, OwnerLocation][], lost: boolean, canEdit = !lost, settings = auto) =>
  normalizeWorkList(
    buildWorkList(
      { cards: cards.map(([c, o]) => owned(c, o, lost)), stale: [], problems: [] },
      settings,
      () => canEdit,
    ),
  );
const firstRow = (...args: Parameters<typeof list>) => list(...args).epics[0]?.features[0];

/** The row of `card`, a story of FEAT-1 in a worktree, on a server that says it can be edited. */
const storyRow = (card: Card, lost: boolean) =>
  firstRow(
    [
      [feature("FEAT-1"), BRANCH],
      [card, TREE],
    ],
    lost,
    true,
  )?.stories[0];

describe("an unread card's Work row", () => {
  it("offers no Accept or Hold on a story", () => {
    const cards: [Card, OwnerLocation][] = [
      [feature("FEAT-1"), BRANCH],
      [waiting(), TREE],
    ];
    const row = (lost: boolean) => firstRow(cards, lost)?.stories[0];
    expect(row(false)).toMatchObject({ awaiting: true, held: false });
    expect(row(true)).toMatchObject({ awaiting: false, mergeable: false, unread: true });
    expect(row(true)).not.toHaveProperty("held");
  });

  it("offers neither Accept nor Merge, whatever the server says can be edited", () => {
    expect(storyRow(waiting(), false)).toMatchObject({ awaiting: true });
    expect(storyRow(waiting(), true)).toMatchObject({ awaiting: false });
    expect(storyRow(done("STORY-1"), false)).toMatchObject({ mergeable: true });
    expect(storyRow(done("STORY-1"), true)).toMatchObject({ mergeable: false });
  });

  it("still says that a story is held", () => {
    const held = heldStory(inStage("In Review"), true, "user", at(9));
    const cards: [Card, OwnerLocation][] = [
      [feature("FEAT-1"), BRANCH],
      [held, TREE],
    ];
    expect(firstRow(cards, true)?.stories[0]).toMatchObject({ held: true, unread: true });
  });

  it("still says that a draft needs review, and that its folder is missing", () => {
    const draft = drafted();
    const row = (lost: boolean) => firstRow([[draft, MAIN]], lost);
    expect(row(false)).toMatchObject({ review: true });
    expect(row(false)).not.toHaveProperty("unread");
    expect(row(true)).toMatchObject({ review: true, unread: "folder" });
    expect(row(true)?.filters).toEqual(row(false)?.filters);
  });
});

/** Feature `card` with its two stories done, on its branch. */
const finishedWith = (card: Card): [Card, OwnerLocation][] => [
  [card, BRANCH],
  [done("STORY-1"), BRANCH],
  [done("STORY-2"), BRANCH],
];

describe("an unread feature at UAT", () => {
  it.each([
    ["ready to test", ready],
    ["with a run going", () => run(ready(), [0, "passed"], [1, "failed", "It stays"])],
  ])("%s keeps its scenarios and results, in the list and on its card", (_how, make) => {
    const before = firstRow(finishedWith(make()), false, true, on);
    expect(before?.uat?.scenarios).toHaveLength(3);
    const unread = firstRow(finishedWith(make()), true, false, on);
    expect(unread).toMatchObject({ id: ID, unread: "folder" });
    expect(unread?.uat).toEqual(before?.uat);
    const all = finishedWith(make()).map(([c]) => c);
    const shown = buildCardView(owned(make(), BRANCH, true), false, { config: on, cards: all });
    expect(normalizeCardView(shown)?.uat).toEqual(before?.uat);
  });

  it("has no end to accept or merge", () => {
    const cards = finishedWith(feature(ID));
    expect(firstRow(cards, false, true, config)).toMatchObject({ ending: true });
    expect(firstRow(cards, true, true, config)).not.toHaveProperty("ending");
  });
});

describe("abandoning an unread story", () => {
  it("is refused, also on a feature's branch, where no checkout is needed", () => {
    const card = inStage("Ready");
    expect(abandonRefusal(owned(card, BRANCH, false), card.id, config, false)).toBeNull();
    expect(abandonRefusal(owned(card, BRANCH, true), card.id, config, false)).toBe(ABANDON_MESSAGES.readOnly);
  });
});
