/**
 * The Work list's bridge (ADR 0016): a live list of the project's epics, features and stories, read by the local
 * server from each card's owner, and the two actions on a stale copy. This module holds the bridge's shape, its
 * wording, the filters, and how the client calls the server.
 */
import { errorMessage } from "@featra/work-format/guards";
import type { CopyActionResult } from "@featra/work-format/protocol";
import { normalizeCopyActionResult } from "@featra/work-format/protocol-copy";
import {
  EMPTY_WORK_LIST,
  normalizeWorkList,
  type EpicRow,
  type FeatureRow,
  type StoryRow,
  type WorkFilter,
  type WorkList,
} from "@featra/work-format/work-list";
import { CONTAINER_STATUS_LABELS } from "@featra/work-format/card-view";
import { noCards, serverCards, type CardBridge } from "./card-pane.ts";
import type { ServerClient } from "./server-client.ts";
import { noBugs, serverBugs, type BugBridge } from "./bugs.ts";
import { noReviews, serverReviews, type ReviewBridge } from "./review-screen.ts";
import { noEvidence, serverEvidence, type EvidenceBridge } from "./evidence.ts";
import { noUat, serverUat, type UatBridge } from "./uat.ts";

export type { CopyActionResult, WorkList };

/** What a watch hears: the latest list, and why it is out of date when it is. */
export interface WorkUpdate {
  list: WorkList;
  error: string | null;
}

/** The list, the stale-copy actions, and the card pane's card (ADR 0017). */
export interface WorkBridge extends CardBridge, BugBridge, ReviewBridge, EvidenceBridge, UatBridge {
  /** Calls back with the project's list now and on every change; returns the stop. */
  watch: (dir: string, listener: (update: WorkUpdate) => void) => () => void;
  /** Writes a stale copy's edit to the owner's card, then puts the copy back as git has it. */
  applyCopy: (dir: string, key: string) => Promise<CopyActionResult>;
  /** Puts a stale copy back as git has it. */
  discardCopy: (dir: string, key: string) => Promise<CopyActionResult>;
  /** Asks the server to read every open PR again soon: the window regained focus (STORY-11). */
  refreshPrs: () => void;
}

export type ListFilter = "all" | WorkFilter;

export const LIST_FILTERS: readonly { id: ListFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "in-progress", label: "In progress" },
  { id: "needs-review", label: "Needs review" },
  { id: "backlog", label: "Backlog" },
  { id: "done", label: "Done" },
];

export const WORK_COPY = {
  region: "Work list",
  filters: "Filter features",
  noEpic: "No epic",
  noFeature: "No feature",
  loading: "Loading…",
  empty: "No cards yet.",
  noMatch: "No features match this filter.",
  columns: ["Feature", "Status", "Progress", "Tasks", "Scope"],
  storyColumns: ["Story", "Stage", "Criteria", "Tasks", "PR"],
  stale: "Edited outside its owner",
  staleMark: "Edited elsewhere",
  staleDetail: (where: string, owner: string) => `Changed in ${where}. The card is owned by ${owner}.`,
  apply: "Apply to owner",
  discard: "Discard",
  dismiss: "Dismiss",
  dismissOf: (id: string) => `Dismiss ${id}'s message`,
  problems: "Some cards can't be shown",
  bugs: (n: number) => (n === 1 ? "1 open bug" : `${n} open bugs`),
  addedLater: "added",
  review: "Review",
  reviewDraft: "Review draft",
  reviewDraftOf: (id: string) => `Review draft ${id}`,
  /** On a feature whose worktree's folder, or the files in it, is missing (BUG-157); its card says which, and what to do. */
  folderMissing: "Folder missing",
  filesMissing: "Files missing",
  openFeature: "Open",
  openFeatureOf: (id: string) => `Open ${id}`,
  start: "Start",
  startOf: (id: string) => `Start ${id}`,
  queued: "Queued",
  stopped: "Stopped",
  stop: "Stop",
  resume: "Resume",
  stopOf: (id: string) => `Stop ${id}`,
  resumeOf: (id: string) => `Resume ${id}`,
  openSession: "Session",
  openSessionOf: (id: string) => `Open the session of ${id}`,
  none: "—",
  epic: "epic",
  bug: "Bug",
  showStories: (title: string) => `Show stories of ${title}`,
} as const;

/** Why a feature is only shown, as its own card can't be read (BUG-157), where that card isn't in view. */
export const UNREAD_COPY = {
  why: {
    folder: "Its folder is missing.",
    files: "Its folder is missing its cards.",
    card: "Its card can't be read.",
  },
  next: "Open the card to see what to do.",
} as const;

/** The feature progress pane's words (STORY-24). */
export const PROGRESS_COPY = {
  open: "Feature progress",
  rowOf: (id: string) => `Feature progress of ${id}`,
  pane: (id: string) => `${id} progress`,
  close: "Close feature progress",
  card: "Card",
  cardOf: (id: string) => `${id} card`,
  added: "Added",
  openBugs: "Open bugs",
  branch: "Branch",
  notStarted: "Not started",
  merged: "Merged",
  stories: "Stories",
  noStories: "No stories yet.",
  criteria: "Criteria",
  tasks: "Tasks",
  pr: "PR",
  backTo: (id: string) => `Back to ${id} progress`,
  gone: "This feature isn't in the project any more.",
  burnUp: "Burn-up chart",
  burnUpByDay: "Burn-up by day",
  chartStarts: "The chart starts when the feature goes in progress.",
  scope: "Scope",
  done: "Done",
  day: "Day",
} as const;

/** The List and Board toggle and the stage board's words (STORY-17). */
export const BOARD_COPY = {
  layout: "Layout",
  list: "List",
  board: "Board",
  region: "Stage board",
  features: "Filter by feature",
  allFeatures: "All features",
  feature: (id: string, title: string) => `${id} ${title}`,
} as const;

/** How a feature's status reads in the list. */
export const featureStatusLabel = (status: string | null) =>
  status === null ? WORK_COPY.none : (CONTAINER_STATUS_LABELS[status] ?? status);

/** Every story and bug row in `list`: under features, and on the project bug list (STORY-13). */
export const storyRows = (list: WorkList): StoryRow[] => [
  ...list.epics.flatMap((e) => e.features).flatMap((f) => f.stories),
  ...(list.bugs ?? []),
];

/** How many features each chip shows. A feature can count under more than one. */
export function filterCounts(epics: readonly EpicRow[]): Record<ListFilter, number> {
  const features = epics.flatMap((e) => e.features);
  const n = (filter: WorkFilter) => features.filter((f) => f.filters.includes(filter)).length;
  return {
    all: features.length,
    "in-progress": n("in-progress"),
    "needs-review": n("needs-review"),
    backlog: n("backlog"),
    done: n("done"),
  };
}

/** The epics with only the features under `filter`; epics left with none are dropped. */
export function filterEpics(epics: readonly EpicRow[], filter: ListFilter): EpicRow[] {
  if (filter === "all") return [...epics];
  const keep = (f: FeatureRow) => f.filters.includes(filter);
  return epics.flatMap((e) => {
    const features = e.features.filter(keep);
    return features.length ? [{ ...e, features }] : [];
  });
}

const copyError = (err: unknown): CopyActionResult => ({ ok: false, error: errorMessage(err) });

/** The bridge's work methods over the server client. */
export function serverWork(server: ServerClient): WorkBridge {
  return {
    ...serverCards(server),
    ...serverBugs(server),
    ...serverReviews(server),
    ...serverEvidence(server),
    ...serverUat(server),
    watch(dir, listener) {
      let last = EMPTY_WORK_LIST;
      return server.watch(
        "work.watch",
        { dir },
        {
          data: (raw) => {
            last = normalizeWorkList(raw);
            listener({ list: last, error: null });
          },
          error: (message) => listener({ list: last, error: message }),
        },
      );
    },
    applyCopy: (dir, key) => server.call("work.applyCopy", { dir, key }).then(normalizeCopyActionResult, copyError),
    discardCopy: (dir, key) => server.call("work.discardCopy", { dir, key }).then(normalizeCopyActionResult, copyError),
    refreshPrs: () => void server.call("prs.refresh", {}).catch(() => {}),
  };
}

/** A browser tab has no folders, so no cards. */
export function noWork(error: string): WorkBridge {
  return {
    ...noCards(error),
    ...noBugs(error),
    ...noReviews(error),
    ...noEvidence(error),
    ...noUat(error),
    watch(_dir, listener) {
      listener({ list: EMPTY_WORK_LIST, error });
      return () => {};
    },
    applyCopy: async () => ({ ok: false, error }),
    discardCopy: async () => ({ ok: false, error }),
    refreshPrs() {},
  };
}
