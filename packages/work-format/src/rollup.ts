import type { BurnUpPoint } from "./burn-up.ts";
import { stageCategory } from "./config.ts";
import { createdMs, existsAt, parentAt, statusAt, taskEditTimes, tasksAt } from "./history.ts";
import {
  CANCELLED,
  type Card,
  type CardType,
  type ContainerStatus,
  type Origin,
  type ProgressMode,
  type ProjectConfig,
} from "./types.ts";

// Rollups are always computed from cards, never stored (ADR 0003).

const isItem = (c: Card) => c.type === "story" || c.type === "bug";
const ms = (iso: string) => Date.parse(iso);
const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");

function isDone(status: string | null, config: ProjectConfig): boolean {
  return status !== null && stageCategory(status, config) === "done";
}

/** stories and bugs currently under a feature, excluding Cancelled ones. */
export function itemsOf(featureId: string, cards: readonly Card[]): Card[] {
  return cards.filter((c) => isItem(c) && c.parent === featureId && c.status !== CANCELLED);
}

export interface Progress {
  done: number;
  total: number;
  unit: ProgressMode;
  /** e.g. "6 of 10 stories done". Counts only: never a percentage of effort. */
  label: string;
}

export function progressLabel(done: number, total: number, unit: ProgressMode | "features"): string {
  const [one, many] =
    unit === "stories" ? ["story", "stories"] : unit === "tasks" ? ["task", "tasks"] : ["feature", "features"];
  // Nothing to count yet reads as that, not "0 of 0" (STORY-81).
  if (total === 0) return `No ${many} yet`;
  return `${done} of ${total} ${total === 1 ? one : many} done`;
}

/**
 * Feature progress as counts. In `tasks` mode a done story counts all its tasks as done,
 * so a story that finished without ticking boxes doesn't drag the count.
 */
export function featureProgress(featureId: string, cards: readonly Card[], config: ProjectConfig): Progress {
  const items = itemsOf(featureId, cards);
  let done = 0;
  let total = 0;
  for (const item of items) {
    const itemDone = isDone(item.status, config);
    if (config.progress === "stories") {
      total += 1;
      if (itemDone) done += 1;
    } else {
      total += item.tasks.length;
      done += itemDone ? item.tasks.length : item.tasks.filter((t) => t.done).length;
    }
  }
  return { done, total, unit: config.progress, label: progressLabel(done, total, config.progress) };
}

export function epicProgress(epicId: string, cards: readonly Card[]): { done: number; total: number; label: string } {
  const features = cards.filter((c) => c.type === "feature" && c.parent === epicId && c.status !== "cancelled");
  const done = features.filter((f) => f.status === "done").length;
  return { done, total: features.length, label: progressLabel(done, features.length, "features") };
}

/** Cards that were ever under this feature, according to their current parent or their history. */
function everUnder(featureId: string, cards: readonly Card[]): Card[] {
  return cards.filter(
    (c) =>
      isItem(c) &&
      (c.parent === featureId ||
        c.history.some((e) => e.field === "parent" && (e.to === featureId || e.from === featureId))),
  );
}

function memberAt(card: Card, featureId: string, t: number): boolean {
  return existsAt(card, t) && parentAt(card, t) === featureId && statusAt(card, t) !== CANCELLED;
}

/** Feature statuses past the start: the first move into one of them is the scope baseline. */
const STARTED: ReadonlySet<string | null> = new Set<ContainerStatus>(["active", "done"]);

/**
 * The scope baseline (ADR 0038): the moment the feature went in progress, read from its own history (Start writes that
 * status event, ADR 0024). Null before then. The first such event wins, so the baseline never moves. A feature in
 * progress whose history never records the move (its status edited by hand) went in progress no earlier than its
 * last recorded status change or its creation, whichever is later, so stories planned before it stay planned. A
 * `baseline` an approval stored before ADR 0038 is ignored.
 */
export function scopeBaseline(featureId: string, cards: readonly Card[]): string | null {
  const feature = cards.find((c) => c.id === featureId && c.type === "feature");
  if (!feature) return null;
  const moved = feature.history.find((e) => e.field === "status" && STARTED.has(e.to));
  if (moved) return moved.at;
  if (!STARTED.has(feature.status)) return null;
  const last = feature.history.findLast((e) => e.field === "status");
  const times = [feature.created, last?.at].filter((t): t is string => !!t && Number.isFinite(ms(t)));
  return times.length ? iso(Math.max(...times.map(ms))) : null;
}

/** The latest moment the card joined this feature (created under it, or moved under it), in milliseconds. */
function joinedMs(card: Card, featureId: string): number | null {
  let joined: number | null = null;
  const parentEvents = card.history.filter((e) => e.field === "parent");
  const initialParent = parentEvents[0] ? parentEvents[0].from : card.parent;
  if (initialParent === featureId) joined = createdMs(card);
  for (const e of parentEvents) if (e.to === featureId) joined = ms(e.at);
  return joined !== null && Number.isFinite(joined) ? joined : null;
}

/** The latest moment the card joined this feature (created under it, or moved under it). */
export function joinedAt(card: Card, featureId: string): string | null {
  const joined = joinedMs(card, featureId);
  return joined === null ? null : iso(joined);
}

export interface AddedItem {
  id: string;
  title: string;
  type: CardType;
  origin: Origin;
  at: string;
}

/** Added items counted apart: stories (made or moved in after the baseline) and bugs. */
export interface AddedCounts {
  stories: number;
  bugs: number;
}

export interface ScopeSummary {
  /** When the feature went in progress; null before. */
  baseline: string | null;
  /** Items (not Cancelled) that joined after the baseline, with their origin. */
  added: AddedItem[];
  addedCounts: AddedCounts;
  /** e.g. "+3 added: 2 stories · 1 bug"; empty when nothing was added. */
  addedBreakdown: string;
  bugs: { total: number; open: number };
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "+3 added: 2 stories · 1 bug", leaving out a kind with none; empty when nothing was added. */
export function addedBreakdown({ stories, bugs }: AddedCounts): string {
  const parts = [];
  if (stories) parts.push(counted(stories, "story", "stories"));
  if (bugs) parts.push(counted(bugs, "bug", "bugs"));
  return parts.length ? `+${stories + bugs} added: ${parts.join(" · ")}` : "";
}

export function scopeSummary(featureId: string, cards: readonly Card[], config: ProjectConfig): ScopeSummary {
  const baseline = scopeBaseline(featureId, cards);
  const items = itemsOf(featureId, cards);
  const added: AddedItem[] = [];
  // Added scope is what joined after the baseline. An item that joined in the same instant counts as planned.
  if (baseline !== null) {
    for (const c of items) {
      const joined = joinedMs(c, featureId);
      if (joined === null || joined <= ms(baseline)) continue;
      added.push({ id: c.id, title: c.title, type: c.type, origin: c.origin, at: iso(joined) });
    }
  }
  const addedCounts = {
    stories: added.filter((a) => a.type !== "bug").length,
    bugs: added.filter((a) => a.type === "bug").length,
  };
  const bugs = items.filter((c) => c.type === "bug");
  return {
    baseline,
    added,
    addedCounts,
    addedBreakdown: addedBreakdown(addedCounts),
    bugs: { total: bugs.length, open: bugs.filter((b) => !isDone(b.status, config)).length },
  };
}

/**
 * Burn-up series for a feature, built only from cards' `history[]` (never commit times),
 * so uncommitted changes are included. It counts what the progress setting counts, as `featureProgress` does: items
 * (stories and bugs, so a bug is added scope), or their tasks in `tasks` mode, where an item weighs the tasks it had
 * then (`tasksAt`) and a done item counts them all. Ticks aren't in the history, so a ticked task of an open item counts
 * only in the feature row's own count, the chart's last point (burn-up.ts). No forecast (ADR 0005).
 * It starts at the scope baseline (ADR 0038), so its scope line and "+N added" agree, and is empty before the feature
 * goes in progress. A point is emitted whenever scope or done changes. The last point is the cards' current state: a
 * status or parent edited by hand, with no history event, counts from the last recorded change, as the baseline does.
 * The caller may pass the baseline it already has.
 */
export function burnUp(
  featureId: string,
  cards: readonly Card[],
  config: ProjectConfig,
  baseline: string | null = scopeBaseline(featureId, cards),
): BurnUpPoint[] {
  const relevant = everUnder(featureId, cards);
  if (baseline === null || !relevant.length) return [];
  const start = ms(baseline);
  const tasks = config.progress === "tasks";
  const times = new Set<number>([start]);
  for (const c of relevant) {
    const created = createdMs(c);
    if (Number.isFinite(created)) times.add(created);
    for (const e of c.history) if (e.field === "status" || e.field === "parent") times.add(ms(e.at));
    if (tasks) for (const t of taskEditTimes(c)) times.add(t);
  }
  const points: BurnUpPoint[] = [];
  const step = (t: number, scope: number, done: number) => {
    const last = points.at(-1);
    if (!last || last.scope !== scope || last.done !== done) points.push({ at: iso(t), scope, done });
  };
  const sorted = [...times].filter((x) => x >= start).toSorted((a, b) => a - b);
  for (const t of sorted) {
    let scope = 0;
    let done = 0;
    for (const c of relevant) {
      if (!memberAt(c, featureId, t)) continue;
      const weight = tasks ? tasksAt(c, t) : 1;
      scope += weight;
      if (isDone(statusAt(c, t), config)) done += weight;
    }
    step(t, scope, done);
  }
  // The cards as they are now, counted as `featureProgress` counts them (ticks of open items aside: they aren't in the
  // history). They differ from the replay only after an edit made by hand, placed at the last recorded change.
  const now = itemsOf(featureId, cards).reduce(
    (sum, c) => {
      const weight = tasks ? c.tasks.length : 1;
      return { scope: sum.scope + weight, done: sum.done + (isDone(c.status, config) ? weight : 0) };
    },
    { scope: 0, done: 0 },
  );
  const lastAt = sorted.at(-1) ?? start;
  if (points.at(-1)?.at === iso(lastAt)) points.pop();
  const before = points.at(-1);
  if (!before || before.scope !== now.scope || before.done !== now.done) {
    // Re-add the last replayed step with the current numbers, or keep the previous one when they are the same.
    points.push({ at: iso(lastAt), ...now });
  }
  return points;
}
