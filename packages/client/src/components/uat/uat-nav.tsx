import { createContext, use, useCallback, useEffect, useMemo, useState } from "react";
import type { SentAnnotation } from "@featra/work-format/annotations";
import type { FeatureRow, WorkList } from "@featra/work-format/work-list";
import { UAT_COPY, type FeatureUat, type ScenarioResult } from "@featra/work-format/uat";
import type { ReviewResult } from "../../card-pane.ts";
import type { FailNote, UatAnswer } from "../../uat.ts";
import type { ViewId } from "../../views.ts";
import type { WorkBridge } from "../../work-list.ts";
import { useWorkList } from "../work/useWorkList.ts";

/**
 * The way between a feature's card and its UAT run (STORY-93): each links to the other. And "Write scenarios again",
 * which starts a feature's Tester where none could start. And the run's Pass and Fail on a scenario (STORY-94), and
 * what goes to the Dev Lead from it: the failures, and feedback that isn't one (STORY-95).
 */
export interface UatNav {
  openRun: (feature: string) => void;
  openCard: (feature: string) => void;
  retry: (feature: string) => Promise<ReviewResult>;
  /** Saves what the user found running scenario `index` of `feature`, titled `title` in the run. */
  result: (
    feature: string,
    index: number,
    title: string,
    result: ScenarioResult,
    more?: FailNote,
  ) => Promise<UatAnswer>;
  /** Sends the run's failures to the Dev Lead, where the send at the run's end didn't go, or again. */
  send: (feature: string) => Promise<UatAnswer>;
  /** Sends feedback that isn't a failure to the Dev Lead, with the annotations made with it (STORY-96). */
  feedback: (feature: string, text: string, annotations?: SentAnnotation[]) => Promise<UatAnswer>;
}

export const UatNavContext = createContext<UatNav | null>(null);

/** The way to a run or a card, or null where the app doesn't give one (a lone pane in a test). */
export const useUatNav = (): UatNav | null => use(UatNavContext);

/** A feature waiting at UAT, as the UAT view lists it. */
export type UatFeature = FeatureRow & { id: string; uat: FeatureUat };

/** The project's features waiting at UAT, in the list's order. */
export const uatFeatures = (list: WorkList | null): UatFeature[] =>
  (list?.epics ?? []).flatMap((e) => e.features.filter((f): f is UatFeature => f.id !== null && f.uat !== undefined));

/**
 * The app's UAT (STORY-93): whether the current project has it on, its features waiting at UAT, the run in front, and
 * the card the UAT view asked Work to open, until Work has opened it. On the UAT view (`view`), a project without UAT
 * goes back to Work: the view isn't in its sidebar.
 */
export function useUatApp(
  work: WorkBridge,
  dir: string | null,
  view: ViewId,
  open: (view: ViewId) => void,
  switchTo: (dir: string) => void,
) {
  const update = useWorkList(work, dir);
  // Only a list the server sent says UAT is off: the empty list beside an error-first update says nothing (BUG-76).
  const off = update?.listed === true && update.list.uat !== true;
  useEffect(() => {
    if (off && view === "uat") open("work");
  }, [off, view, open]);
  const [run, setRun] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const nav = useMemo<UatNav>(
    () => ({
      openRun: (feature) => {
        setRun(feature);
        open("uat");
      },
      openCard: (feature) => {
        setCard(feature);
        open("work");
      },
      retry: async (feature) =>
        dir === null ? { ok: false, error: UAT_COPY.noProject } : work.writeScenarios(dir, feature),
      result: async (feature, index, title, result, more) =>
        dir === null
          ? { ok: false, error: UAT_COPY.noProject }
          : work.uatResult(dir, feature, index, title, result, more),
      send: async (feature) => (dir === null ? { ok: false, error: UAT_COPY.noProject } : work.uatSend(dir, feature)),
      feedback: async (feature, text, annotations) =>
        dir === null ? { ok: false, error: UAT_COPY.noProject } : work.uatFeedback(dir, feature, text, annotations),
    }),
    [open, work, dir],
  );
  const cardOpened = useCallback(() => setCard(null), []);
  // The Inbox's Open run: the feature's project first, when it isn't the current one.
  const openRunIn = useCallback(
    (feature: string, project: string) => {
      if (project !== dir) switchTo(project);
      nav.openRun(feature);
    },
    [dir, switchTo, nav],
  );
  // The Inbox's Open card (BUG-124), the same way.
  const openCardIn = useCallback(
    (id: string, project: string) => {
      if (project !== dir) switchTo(project);
      nav.openCard(id);
    },
    [dir, switchTo, nav],
  );
  const list = update?.list ?? null;
  return { nav, on: list?.uat === true, list, run, setRun, card, cardOpened, openRunIn, openCardIn };
}
