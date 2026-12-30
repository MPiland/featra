/**
 * One card from two copies of it that were each changed since they were last the same (BUG-136): a merged story's card
 * on its feature's branch, and the one in the story's folder when that outlived the merge. What only one copy changed
 * is kept, so neither side's edit is lost; what both changed to something else is a clash, for the user to settle.
 * Both histories are kept whole, in the order they happened: they are append-only (ADR 0002), and what Accept, checks
 * and proofs did is read from them (ADR 0004). A list whose copies are as long as before is compared item by item, so a
 * proof ticked on one side and a criterion reworded on the other both stay.
 */
import { KNOWLEDGE_KEY } from "./knowledge-card.ts";
import type { Card, HistoryEvent } from "./types.ts";
import { canonical } from "./utils/canonical.ts";

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Something both copies changed to another value, as the user knows it, and what the feature's copy has when it is short. */
export interface CardClash {
  what: string;
  there: string | null;
}

export type CardMerge = { ok: true; card: Card } | { ok: false; clashes: CardClash[] };

/** The card's fields as a clash names them. The rest are "details". */
const NAMES: Partial<Record<string, string>> = {
  title: "title",
  status: "stage",
  description: "description",
  acs: "acceptance criteria",
  tasks: "tasks",
  notes: "notes",
  parent: "feature",
};
const KNOWLEDGE_NAME = "knowledge changes";
const DETAILS = "details";
/** The names that take "was"; the rest are plural. */
const ONE = new Set(["title", "stage", "description", "feature"]);
/** The fields a clash gives the feature's value of. */
const SHORT = new Set(["title", "status", "parent"]);

type Fields = Record<string, unknown>;
const fieldsOf = (item: object | undefined): Fields => ({ ...item });
const CLASH = Symbol("clash");

/** The value both copies agree on from `base`, or CLASH. */
function pick(base: unknown, here: unknown, there: unknown): unknown {
  if (same(here, there) || same(base, there)) return here;
  return same(base, here) ? there : CLASH;
}

/** `pick` for each key of the three. A key that is left out counts as a value of its own. */
function pickEach(base: Fields, here: Fields, there: Fields): { out: Fields; clashes: string[] } {
  const out: Fields = {};
  const clashes: string[] = [];
  for (const key of new Set([...Object.keys(there), ...Object.keys(here)])) {
    const value = pick(base[key], here[key], there[key]);
    if (value === CLASH) clashes.push(key);
    else if (value !== undefined) out[key] = value;
  }
  return { out, clashes };
}

/** A checklist: item by item while no copy added or removed one, else as a whole. */
function pickList<T extends object>(base: readonly T[], here: readonly T[], there: readonly T[]): unknown {
  const whole = pick(base, here, there);
  if (whole !== CLASH || base.length !== here.length || base.length !== there.length) return whole;
  const items = base.map((item, i) => pickEach(fieldsOf(item), fieldsOf(here[i]), fieldsOf(there[i])));
  return items.some((i) => i.clashes.length) ? CLASH : items.map((i) => i.out);
}

/** Whether `history` begins with all of `start`. */
export const continues = (history: readonly HistoryEvent[], start: readonly HistoryEvent[]): boolean =>
  start.length <= history.length && start.every((e, i) => same(e, history[i]));

/** Every event of both, those after what they share by when they happened. One that both have is there once. */
function bothHistories(here: readonly HistoryEvent[], there: readonly HistoryEvent[]): HistoryEvent[] {
  let shared = 0;
  while (shared < Math.min(here.length, there.length) && same(here[shared], there[shared])) shared++;
  const theirs = there.slice(shared);
  const twice = [...theirs];
  const ours = here.slice(shared).filter((e) => {
    const at = twice.findIndex((t) => same(t, e));
    if (at >= 0) twice.splice(at, 1);
    return at < 0;
  });
  const out = there.slice(0, shared);
  // Each side's own order stands, whatever its clock said.
  for (let [a, b] = [ours[0], theirs[0]]; a && b; [a, b] = [ours[0], theirs[0]]) {
    const first = a.at < b.at;
    out.push(first ? a : b);
    (first ? ours : theirs).shift();
  }
  return [...out, ...theirs, ...ours];
}

/** The moves `history` has. */
const moves = (history: readonly HistoryEvent[]) => history.filter((e) => e.field === "status");
/** Whether `all` has each of `some`. */
const has = (all: HistoryEvent[], some: HistoryEvent[]) => some.every((e) => all.some((a) => same(a, e)));

/** The fields compared as one value each: not the lists, the unknown keys, the stage or the history. */
function flat(card: Card): Fields {
  const { history: _h, extra: _e, acs: _a, tasks: _t, status: _s, ...rest } = card;
  return { ...rest };
}

/**
 * The stage: one copy's when only it moved the card. Where both did, the copy that also has every move of the other is
 * the later one, such as the feature's once a mark reached it but not the folder.
 */
function pickStatus(base: Card | null, here: Card, there: Card): unknown {
  const value = pick(base?.status, here.status, there.status);
  if (value !== CLASH) return value;
  const [ours, theirs] = [moves(here.history), moves(there.history)];
  if (has(theirs, ours)) return there.status;
  return has(ours, theirs) ? here.status : CLASH;
}

/**
 * `here`, the folder's card, and `there`, the feature's, as one, from `base`, the card as they last both had it. Without
 * a base every difference is a clash, but for the histories.
 */
export function mergeCards(base: Card | null, here: Card, there: Card): CardMerge {
  const names: CardClash[] = [];
  const clash = (what: string, value: unknown = null) => {
    if (!names.some((n) => n.what === what)) names.push({ what, there: typeof value === "string" ? value : null });
  };
  const theirs = flat(there);
  const fields = pickEach(base ? flat(base) : {}, flat(here), theirs);
  for (const key of fields.clashes) clash(NAMES[key] ?? DETAILS, SHORT.has(key) ? theirs[key] : null);
  const extra = pickEach(base?.extra ?? {}, here.extra, there.extra);
  for (const key of extra.clashes) clash(key === KNOWLEDGE_KEY ? KNOWLEDGE_NAME : DETAILS);
  const status = pickStatus(base, here, there);
  if (status === CLASH) clash("stage", there.status);
  const acs = base ? pickList(base.acs, here.acs, there.acs) : pick(null, here.acs, there.acs);
  if (acs === CLASH) clash("acceptance criteria");
  const tasks = base ? pickList(base.tasks, here.tasks, there.tasks) : pick(null, here.tasks, there.tasks);
  if (tasks === CLASH) clash("tasks");
  if (names.length) return { ok: false, clashes: names };
  const history = bothHistories(here.history, there.history);
  const lists = { status, acs, tasks, extra: extra.out, history };
  return { ok: true, card: Object.assign({ ...there }, fields.out, lists) };
}

/**
 * The card `here` last had in common with its branch, among that branch's `versions` of it, oldest first: the one it still
 * is, else the first whose whole history `here` goes on from. The first, as an edit made straight in the file adds no
 * event, and a later version may have one that `here` never had. Null when there is none.
 */
export function commonCard(here: Card, versions: readonly Card[]): Card | null {
  const exact = versions.findLast((v) => same(v, here));
  if (exact) return exact;
  let best: Card | null = null;
  for (const v of versions) {
    if (continues(here.history, v.history) && v.history.length > (best?.history.length ?? -1)) best = v;
  }
  return best;
}

/** What a clash of card `id`, as its folder has it and the user sees it, with its copy on `branch` is told as. */
export function clashText(id: string, branch: string, clashes: readonly CardClash[]): string {
  const [first] = clashes;
  if (clashes.length === 1 && first?.there)
    return `${id}'s ${first.what} was changed both on this card and in ${branch}, where it is "${first.there}".`;
  const list = clashes.map((c) => c.what);
  const last = list.pop() ?? DETAILS;
  const named = list.length ? `${list.join(", ")} and ${last}` : last;
  return `${id}'s ${named} ${list.length || !ONE.has(last) ? "were" : "was"} changed both on this card and in ${branch}.`;
}
