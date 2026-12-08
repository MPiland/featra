import { createContext, use, useCallback, useMemo, useState } from "react";
import type { FeatureRow, WorkList } from "@featra/work-format/work-list";
import type { FeatureUat } from "@featra/work-format/uat";
import type { ViewId } from "../../views.ts";
import type { WorkBridge } from "../../work-list.ts";
import { useWorkList } from "../work/useWorkList.ts";

/** The way between a feature's card and its UAT run (STORY-93): each links to the other. */
export interface UatNav {
  openRun: (feature: string) => void;
  openCard: (feature: string) => void;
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
 * the card the UAT view asked Work to open, until Work has opened it.
 */
export function useUatApp(
  work: WorkBridge,
  dir: string | null,
  open: (view: ViewId) => void,
  switchTo: (dir: string) => void,
) {
  const update = useWorkList(work, dir);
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
    }),
    [open],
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
  return { nav, on: update?.list.uat === true, list: update?.list ?? null, run, setRun, card, cardOpened, openRunIn };
}
