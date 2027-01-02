import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { isWorking, type ChatSummary } from "@featra/work-format";
import type { StoryRow } from "@featra/work-format/work-list";
import type { ProjectRef } from "../../projects.ts";
import {
  BOARD_COPY,
  filterCounts,
  filterEpics,
  LIST_FILTERS,
  WORK_COPY,
  type ListFilter,
  type WorkBridge,
} from "../../work-list.ts";
import type { WorkLayout } from "../../work-layout.ts";
import { OpenBrowserContext } from "../browser/browser-context.tsx";
import { useBrowserDock } from "../browser/useBrowserDock.tsx";
import { SegmentedControl } from "../controls/SegmentedControl.tsx";
import { SelectedCard } from "./card-selection.tsx";
import { useMeasuredWidth, type ChosenWidth } from "./PaneHandle.tsx";
import { workColumns, workGridTemplate } from "../../work-columns.ts";
import { WorkColumnsContext } from "./work-columns-context.tsx";
import { SidePane, type Docked } from "./SidePane.tsx";
import { Epic } from "./Epic.tsx";
import { NewBug } from "./NewBug.tsx";
import { OpenFeaturesContext, useOpenFeatures } from "./open-features.tsx";
import { ProjectBugs } from "./ProjectBugs.tsx";
import { ReviewDraft } from "./review-draft.tsx";
import { OpenReview } from "./review-opener.tsx";
import { ReviewScreen } from "./ReviewScreen.tsx";
import { StageBoard } from "./StageBoard.tsx";
import { StoryAgentsContext, type StoryAgents } from "./story-agents.tsx";
import { useDockedPane } from "./useDockedPane.ts";
import { StaleCopies } from "./StaleCopies.tsx";
import { StaleCards } from "./stale-mark.tsx";
import { useWorkList } from "./useWorkList.ts";

const LAYOUTS = [
  { value: "list", label: BOARD_COPY.list },
  { value: "board", label: BOARD_COPY.board },
] as const satisfies readonly { value: WorkLayout; label: string }[];

/**
 * The project's epics, features and stories, each from its owner (ADR 0002), kept live by the server (ADR 0016).
 * Filter chips narrow the features; stale copies are flagged above the list. A story opens in the card pane, docked
 * beside the list (ADR 0017); a feature's Progress opens its progress pane in the same place (STORY-24). Closing either
 * puts focus back on the row it came from. The pane's width is the user's choice, fitted
 * to the work area so the list keeps its minimum (`pane-width.ts`). The header's toggle shows the stage board instead
 * of the list (STORY-17), remembered per project by the host.
 */
export function WorkList(props: {
  work: WorkBridge;
  project: ProjectRef;
  paneWidth: ChosenWidth;
  /** The list or the stage board (STORY-17), and the header toggle's choice. */
  layout: WorkLayout;
  onLayout: (layout: WorkLayout) => void;
  /** Opens the chat that drafted a feature, with the draft pane (STORY-49). */
  onReviewDraft: (chat: string) => void;
  /** Whether the project has that chat; Review draft falls back to this pane when its chat is gone. */
  hasChat: (chat: string) => boolean;
  /** The project's chats, for a story row to say Queued (STORY-9). */
  chats?: readonly ChatSummary[];
  /** Opens a chat: a story row's link to its session (STORY-9). */
  onOpenChat?: (chat: string) => void;
  /** A card to open in the pane, asked from elsewhere (a UAT run's Open card, STORY-93), and the call once it is open. */
  openCard?: { id: string | null; opened: () => void };
}) {
  const {
    work,
    project,
    paneWidth,
    layout,
    onLayout,
    onReviewDraft,
    hasChat,
    chats = [],
    onOpenChat = () => {},
    openCard,
  } = props;
  const update = useWorkList(work, project.dir);
  const [filter, setFilter] = useState<ListFilter>("all");
  const openFeatures = useOpenFeatures();
  // One pane on the right: a card (with the card it was reached from, so it can go back) or a feature's progress.
  const [docked, setDocked] = useState<Docked | null>(null);
  const select = useCallback((id: string) => setDocked({ kind: "card", id, focus: true }), []);
  // A card asked from elsewhere opens as the ask arrives (set during render, not in an effect), and the asker hears it.
  const asked = openCard?.id ?? null;
  const askedDone = openCard?.opened;
  const [seenAsk, setSeenAsk] = useState<string | null>(null);
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (asked !== null) setDocked({ kind: "card", id: asked, focus: true });
  }
  useEffect(() => {
    if (asked !== null) askedDone?.();
  }, [asked, askedDone]);
  const openProgress = useCallback((feature: string) => setDocked({ kind: "progress", feature, focus: true }), []);
  const paneId = useId();
  const layoutName = useId();
  const listRef = useRef<HTMLElement>(null);
  // A feature's review screen (STORY-69) in place of the list; Back puts focus on the Review button it came from.
  const [reviewing, setReviewing] = useState<string | null>(null);
  const reviewed = useRef<string | null>(null);
  useEffect(() => {
    if (reviewing !== null || !reviewed.current) return;
    listRef.current?.querySelector<HTMLElement>(`[data-card="${reviewed.current}"] .row-review`)?.focus();
    reviewed.current = null;
  }, [reviewing]);
  // The Browser pane (STORY-74), at the right of the card pane when both are open.
  const browser = useBrowserDock(project.dir, docked !== null, { list: update?.list, chats, openChat: onOpenChat });
  const { splitRef, split, cardSplit, width, onMove, choose } = useDockedPane(paneWidth, browser.reserve);
  // The list's columns (STORY-62): fewer with the pane open, and only those that fit, so no cell wraps or clips.
  const listWidth = useMeasuredWidth(listRef);
  const columns = useMemo(() => workColumns(listWidth, docked !== null), [listWidth, docked]);
  const grid: CSSProperties & Record<"--work-grid", string> = { "--work-grid": workGridTemplate(columns) };
  const reviewDraft = useCallback(
    (chat: string, feature: string) => (hasChat(chat) ? onReviewDraft(chat) : select(feature)),
    [hasChat, onReviewDraft, select],
  );
  const storyAgents = useMemo<StoryAgents>(() => {
    const rows = new Map<string, { story: StoryRow; featureActive: boolean }>();
    for (const epic of update?.list.epics ?? [])
      for (const f of epic.features)
        for (const story of f.stories) rows.set(story.id, { story, featureActive: f.status === "active" && !f.unread });
    for (const bug of update?.list.bugs ?? []) rows.set(bug.id, { story: bug, featureActive: false });
    return {
      row: (id) => rows.get(id) ?? null,
      queued: (id) => chats.some((c) => c.story?.id === id && c.queued === true),
      working: (id) => chats.some((c) => c.story?.id === id && isWorking(c)),
      stalled: (id) => chats.some((c) => c.story?.id === id && c.stalled === true),
      hasChat,
      stops: {
        stop: (id) => work.stopStory(project.dir, id),
        resume: (id) => work.resumeStory(project.dir, id),
      },
      acceptance: {
        accept: (id) => work.acceptStory(project.dir, id),
        sendBack: (id, reason, addCriterion) => work.sendBackStory(project.dir, id, reason, addCriterion),
      },
      merge: (id) => work.mergeStory(project.dir, id),
      hold: (id, held) => work.holdStory(project.dir, id, held),
      start: (id) => work.startStory(project.dir, id),
      open: onOpenChat,
    };
  }, [update, chats, hasChat, work, project.dir, onOpenChat]);
  const selected = docked?.kind === "card" ? docked.id : null;
  const progress = docked?.kind === "progress" ? docked.feature : null;
  // Focus goes back to the row the pane was opened from: a story's (or its card on the board), or the feature's
  // progress button.
  const close = useCallback(() => {
    setDocked(null);
    if (!docked) return;
    const root = listRef.current;
    const feature = docked.kind === "progress" ? docked.feature : docked.progress;
    const row =
      (docked.kind === "card"
        ? root?.querySelector<HTMLElement>(`[data-card="${docked.id}"] :is(.row-open, .bcard-open)`)
        : null) ?? (feature ? root?.querySelector<HTMLElement>(`[data-card="${feature}"] .row-progress`) : null);
    row?.focus();
  }, [docked]);
  const selection = useMemo(
    () => ({ selected, paneId, open: select, progress, openProgress, close }),
    [selected, paneId, select, progress, openProgress, close],
  );
  const list = update?.list;
  const epics = list ? filterEpics(list.epics, filter) : [];
  const counts = filterCounts(list?.epics ?? []);
  const hasWork = list !== undefined && (list.epics.length > 0 || (list.bugs?.length ?? 0) > 0);
  let body;
  if (!list) body = <p className="meta">{WORK_COPY.loading}</p>;
  // No list has come yet, only why: the alert says it alone, so the project doesn't read as empty (BUG-76).
  else if (!update?.listed) body = null;
  else if (!hasWork) body = <p className="meta">{WORK_COPY.empty}</p>;
  else if (layout === "board") body = <StageBoard list={list} chats={chats} />;
  else {
    body = (
      <>
        {epics.length === 0 && <p className="meta">{WORK_COPY.noMatch}</p>}
        <StaleCards value={new Set(list.stale.map((s) => s.cardId))}>
          <ReviewDraft.Provider value={reviewDraft}>
            <StoryAgentsContext.Provider value={storyAgents}>
              <OpenFeaturesContext.Provider value={openFeatures}>
                {epics.map((e) => (
                  <Epic key={`${filter}|${e.id ?? "none"}`} epic={e} />
                ))}
              </OpenFeaturesContext.Provider>
              <ProjectBugs bugs={list.bugs ?? []} />
            </StoryAgentsContext.Provider>
          </ReviewDraft.Provider>
        </StaleCards>
      </>
    );
  }
  if (reviewing) {
    const back = () => {
      reviewed.current = reviewing;
      setReviewing(null);
    };
    return (
      <div ref={splitRef} className="work-split">
        <ReviewScreen key={reviewing} work={work} dir={project.dir} id={reviewing} onBack={back} />
      </div>
    );
  }
  return (
    <OpenReview.Provider value={setReviewing}>
      <div ref={splitRef} className="work-split">
        <section
          ref={listRef}
          className={layout === "board" ? "work-list on-board" : "work-list"}
          style={grid}
          data-columns={columns.join(" ")}
          aria-label={WORK_COPY.region}
          // Busy while the cards load: its rows come with them (BUG-49).
          aria-busy={!list}
          data-view="work"
          data-project={project.dir}
        >
          {list && (
            <div className="work-head">
              <SegmentedControl
                name={layoutName}
                label={BOARD_COPY.layout}
                value={layout}
                options={LAYOUTS}
                onChange={onLayout}
              />
            </div>
          )}
          {update?.error && (
            <p className="work-error" role="alert">
              {update.error}
            </p>
          )}
          {list && list.problems.length > 0 && (
            <details className="work-problems">
              <summary>{WORK_COPY.problems}</summary>
              <ul>
                {list.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </details>
          )}
          {list && (
            <StaleCopies
              stale={list.stale}
              onApply={(key) => work.applyCopy(project.dir, key)}
              onDiscard={(key) => work.discardCopy(project.dir, key)}
            />
          )}
          {list && (
            // The list's toolbar: its filters, and New bug at the end of the same row.
            <div className="work-toolbar">
              {hasWork && layout === "list" && (
                <div className="wfilter" role="group" aria-label={WORK_COPY.filters}>
                  {LIST_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={filter === f.id ? "fchip on" : "fchip"}
                      data-control="chip"
                      aria-pressed={filter === f.id}
                      onClick={() => setFilter(f.id)}
                    >
                      {f.label} · {counts[f.id]}
                    </button>
                  ))}
                </div>
              )}
              <NewBug bugs={work} dir={project.dir} list={list} />
            </div>
          )}
          <SelectedCard.Provider value={selection}>
            <WorkColumnsContext.Provider value={columns}>{body}</WorkColumnsContext.Provider>
          </SelectedCard.Provider>
        </section>
        {docked && (
          <StoryAgentsContext.Provider value={storyAgents}>
            <OpenBrowserContext.Provider value={browser.opener}>
              <SidePane
                docked={docked}
                onDock={setDocked}
                onClose={close}
                work={work}
                dir={project.dir}
                layout={{ split: cardSplit, width, onMove, choose }}
                paneId={paneId}
                list={list}
                chats={chats}
                onOpenChat={onOpenChat}
                hasChat={hasChat}
              />
            </OpenBrowserContext.Provider>
          </StoryAgentsContext.Provider>
        )}
        {browser.pane(split)}
      </div>
    </OpenReview.Provider>
  );
}
