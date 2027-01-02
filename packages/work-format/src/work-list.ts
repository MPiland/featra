/**
 * Builds the Work list from the owner copies: epics, their features, the features' stories, and the counts. Every
 * count comes from the rollups (ADR 0003) at the moment the list is built; nothing here is stored.
 */
import { acceptsOnBranch, awaitingAcceptance } from "./acceptance.ts";
import { unverifiedStory } from "./done-anyway.ts";
import { isMerged } from "./history.ts";
import { reviewWaits } from "./knowledge-review.ts";
import { mergeRefusal } from "./merge.ts";
import { notMergedOf } from "./auto-merge.ts";
import { draftedBy, needsReview } from "./card-draft-guard.ts";
import { evidenceState } from "./evidence.ts";
import { evidenceLadder, type AcProof } from "./evidence-ladder.ts";
import { acceptedFeature, featureFinishRefusal, type CountedCard } from "./feature-end.ts";
import { parseId } from "./ids.ts";
import { locationLabel, type OwnerLocation } from "./ownership.ts";
import type { LostAs, OwnedCard, Resolution } from "./owner-copies.ts";
import { burnUp, epicProgress, featureProgress, itemsOf, progressLabel, scopeSummary } from "./rollup.ts";
import { holdOf } from "./story-hold.ts";
import { stoppedIn } from "./story-stop.ts";
import { uatOf } from "./uat.ts";
import { featureTone, NOT_DONE_ORDER, segments, stageBreakdown, stageTone, statusBreakdown } from "./work-tones.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";
import { assertNever } from "./utils/guards.ts";
import type {
  EpicRow,
  FeatureRow,
  ProgressCount,
  StaleRow,
  StoryRow,
  Tone,
  WorkFilter,
  WorkList,
} from "./work-list-types.ts";

/** Which filter chips a feature appears under, from its status and its stories' tones. */
export function featureFilters(status: string | null, storyTones: readonly Tone[], review = false): WorkFilter[] {
  const tones = storyTones.filter((t) => t !== "cancelled");
  const out: WorkFilter[] = [];
  const inProgress = status === null ? tones.some((t) => t === "active" || t === "review") : status === "active";
  if (inProgress) out.push("in-progress");
  if (review || tones.includes("review")) out.push("needs-review");
  const backlog = status === null ? tones.includes("idle") : status === "draft" || status === "approved";
  if (backlog) out.push("backlog");
  const done = status === null ? tones.length > 0 && tones.every((t) => t === "done") : status === "done";
  if (done) out.push("done");
  return out;
}

/** Cards in their `order`, then by ID number. */
function byOrder(a: Card, b: Card): number {
  return a.order - b.order || (parseId(a.id)?.n ?? 0) - (parseId(b.id)?.n ?? 0) || a.id.localeCompare(b.id);
}

const labelled = ({ done, total, label }: ProgressCount): ProgressCount => ({ done, total, label });

/**
 * What a row offers from its owner copy: Merge (STORY-12), and Hold with whether it is held (STORY-61). A card whose
 * owner's copy can't be read is in `unread`: it offers nothing, and keeps all it says (BUG-157).
 */
interface RowMarks {
  /** The features whose end applies (`ending`). */
  ending: ReadonlySet<string>;
  mergeable: ReadonlySet<string>;
  holds: ReadonlyMap<string, boolean>;
  unread: ReadonlyMap<string, LostAs | "card">;
}

const ticked = (items: readonly { done: boolean }[]) => ({
  done: items.filter((i) => i.done).length,
  total: items.length,
});

function storyRow(
  card: Card,
  added: ReadonlySet<string>,
  config: ProjectConfig,
  editable: ReadonlySet<string>,
  marks: RowMarks,
): StoryRow {
  const tone = stageTone(card.status, config);
  const held = marks.holds.get(card.id);
  const notMerged = notMergedOf(card);
  const awaiting = editable.has(card.id) && awaitingAcceptance(card, config);
  const ev = evidenceState(card);
  const proofs = card.acs.map((ac, i): AcProof =>
    ev.provenAcs.includes(i + 1) ? "passed" : ac.test ? "linked" : "none",
  );
  return {
    id: card.id,
    type: card.type === "bug" ? "bug" : "story",
    title: card.title,
    stage: card.status,
    tone,
    added: added.has(card.id),
    criteria: ticked(card.acs),
    tasks: ticked(card.tasks),
    pr: card.pr,
    agent: card.agent,
    model: card.model,
    session: card.sessions.at(-1) ?? null,
    ladder: evidenceLadder(ev, proofs, unverifiedStory(card, config)),
    stopped: stoppedIn(card, tone),
    awaiting,
    ...(awaiting && reviewWaits(card) ? { review: true as const } : {}),
    mergeable: marks.mergeable.has(card.id),
    merged: isMerged(card),
    ...(held === undefined ? {} : { held }),
    ...(notMerged ? { notMerged: notMerged.reason } : {}),
    ...(marks.unread.has(card.id) ? { unread: true as const } : {}),
  };
}

/** Whether the feature's end applies: Accept is open to it, or it is accepted and Merge to main waits (STORY-14). */
const ending = (feature: Card, cards: readonly CountedCard[], config: ProjectConfig) =>
  acceptedFeature(feature) || featureFinishRefusal(feature, feature.id, cards, config) === null;

function featureRow(
  feature: Card | null,
  stories: Card[],
  cards: readonly Card[],
  config: ProjectConfig,
  editable: ReadonlySet<string>,
  marks: RowMarks,
  branch: string | null = null,
): FeatureRow {
  const scope = feature ? scopeSummary(feature.id, cards, config) : null;
  const unread = feature ? marks.unread.get(feature.id) : undefined;
  const uat = feature ? uatOf(feature, cards, config) : undefined;
  const review = feature !== null && needsReview(feature);
  const added = new Set(scope?.added.map((a) => a.id));
  const rows = stories.toSorted(byOrder).map((s) => storyRow(s, added, config, editable, marks));
  const counted = feature ? itemsOf(feature.id, cards) : stories.filter((s) => s.status !== CANCELLED);
  const tones = counted.map((s) => stageTone(s.status, config));
  const done = tones.filter((t) => t === "done").length;
  const tasks = rows.reduce((sum, r) => ({ done: sum.done + r.tasks.done, total: sum.total + r.tasks.total }), {
    done: 0,
    total: 0,
  });
  const openBugs = counted.filter((s) => s.type === "bug" && stageTone(s.status, config) !== "done").length;
  return {
    id: feature?.id ?? null,
    title: feature?.title ?? "",
    status: feature?.status ?? null,
    draftedBy: (feature && draftedBy(feature)) || undefined,
    review: review ? true : undefined,
    ...(feature && !unread && marks.ending.has(feature.id) ? { ending: true as const } : {}),
    tone: feature ? featureTone(feature.status) : "idle",
    filters: featureFilters(feature?.status ?? null, tones, review),
    progress: feature
      ? labelled(featureProgress(feature.id, cards, config))
      : { done, total: tones.length, label: progressLabel(done, tones.length, "stories") },
    bar: segments(tones),
    breakdown: stageBreakdown(counted, config),
    notDone: stageBreakdown(counted, config, NOT_DONE_ORDER),
    tasks,
    scope: {
      added: scope?.added.length ?? 0,
      addedBreakdown: scope?.addedBreakdown ?? "",
      openBugs: scope?.bugs.open ?? openBugs,
    },
    ...(branch ? { branch } : {}),
    ...(feature && scope?.baseline
      ? {
          burnUp: {
            since: scope.baseline,
            unit: config.progress,
            points: burnUp(feature.id, cards, config, scope.baseline),
          },
        }
      : {}),
    ...(uat ? { uat } : {}),
    ...(unread ? { unread } : {}),
    stories: rows,
  };
}

/** A stable name for one copy, for the client to hand back to apply or discard it. */
export function copyKey(location: OwnerLocation, path: string): string {
  switch (location.kind) {
    case "main":
      return `main|${path}`;
    case "feature":
      return `feature:${location.branch}|${path}`;
    case "worktree":
      return `worktree:${location.path}|${path}`;
    default:
      return assertNever(location);
  }
}

export function buildWorkList(
  resolution: Resolution,
  config: ProjectConfig,
  /** Whether the card can be edited where it is: Accept and Send back show only then, as in the card pane. */
  canEdit: (owned: OwnedCard) => boolean = () => true,
  /** The cards that say whether a feature is finished, when `resolution` has some that Featra can't read (BUG-157). */
  counted: readonly CountedCard[] = resolution.cards.map((c) => c.card),
): WorkList {
  // Where Accept is offered: a copy that can be edited, or a bug accepted onto its feature's branch (STORY-98).
  const readable = resolution.cards.filter((o) => !o.ownerUnread);
  const editable = new Set(readable.filter((o) => canEdit(o) || acceptsOnBranch(o)).map((o) => o.card.id));
  const marks: RowMarks = {
    ending: new Set(
      resolution.cards.flatMap(({ card: c }) => (c.type === "feature" && ending(c, counted, config) ? [c.id] : [])),
    ),
    mergeable: new Set(
      readable.filter((o) => mergeRefusal(o, o.card.id, config, canEdit(o)) === null).map((o) => o.card.id),
    ),
    holds: new Map(
      resolution.cards.flatMap((o) => {
        const held = holdOf(o, config, canEdit(o));
        return held === undefined ? [] : [[o.card.id, held] as const];
      }),
    ),
    unread: new Map(
      resolution.cards.flatMap((o) => (o.ownerUnread ? [[o.card.id, o.lost ?? ("card" as const)] as const] : [])),
    ),
  };
  const cards = resolution.cards.map((c) => c.card);
  // A started feature's branch: where its card is owned until it merges to main (ADR 0002).
  const branches = new Map(
    resolution.cards.flatMap((o) => (o.owner.kind === "feature" ? [[o.card.id, o.owner.branch] as const] : [])),
  );
  const epics = cards.filter((c) => c.type === "epic").toSorted(byOrder);
  const features = cards.filter((c) => c.type === "feature").toSorted(byOrder);
  const featureIds = new Set(features.map((f) => f.id));
  const epicIds = new Set(epics.map((e) => e.id));
  const items = cards.filter((c) => c.type === "story" || c.type === "bug");
  const rowOf = (f: Card) =>
    featureRow(
      f,
      items.filter((s) => s.parent === f.id),
      cards,
      config,
      editable,
      marks,
      branches.get(f.id) ?? null,
    );

  const rows: EpicRow[] = epics.map((e) => {
    const under = features.filter((f) => f.parent === e.id);
    return {
      id: e.id,
      title: e.title,
      progress: labelled(epicProgress(e.id, cards)),
      bar: segments(under.filter((f) => f.status !== "cancelled").map((f) => featureTone(f.status))),
      breakdown: statusBreakdown(under),
      features: under.map(rowOf),
    };
  });

  const loose = features.filter((f) => !f.parent || !epicIds.has(f.parent)).map(rowOf);
  const featureless = items.filter((s) => !s.parent || !featureIds.has(s.parent));
  // A bug under no feature is on the project bug list (STORY-13), not in the no-feature row.
  const orphans = featureless.filter((s) => s.type !== "bug");
  const bugs = featureless
    .filter((s) => s.type === "bug")
    .toSorted(byOrder)
    .map((b) => storyRow(b, new Set(), config, editable, marks));
  if (orphans.length) loose.push(featureRow(null, orphans, cards, config, editable, marks));
  if (loose.length) {
    const rated = loose.filter((f) => f.id !== null && f.status !== "cancelled");
    const tones = rated.map((f) => f.tone);
    const done = tones.filter((t) => t === "done").length;
    rows.push({
      id: null,
      title: "",
      progress: { done, total: tones.length, label: progressLabel(done, tones.length, "features") },
      bar: segments(tones),
      breakdown: statusBreakdown(rated.map((f) => ({ status: f.status ?? "" }))),
      features: loose,
    });
  }

  const stale: StaleRow[] = resolution.stale.map((s) => ({
    key: copyKey(s.location, s.path),
    cardId: s.cardId,
    where: locationLabel(s.location),
    owner: locationLabel(s.owner),
    path: s.path,
    ...(marks.unread.has(s.cardId) ? { unread: true as const } : {}),
  }));
  // The stage board's columns (STORY-17): the project's stages, in its order.
  const stages = config.stages.map((s) => ({ name: s.name, tone: stageTone(s.name, config) }));
  return {
    epics: rows,
    stale,
    problems: resolution.problems,
    ...(bugs.length ? { bugs } : {}),
    stages,
    ...(config.uat ? { uat: true as const } : {}),
    ...(config.devServerCommand ? { preview: true as const } : {}),
  };
}
