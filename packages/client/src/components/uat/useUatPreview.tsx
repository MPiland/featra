import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { SentAnnotation } from "@featra/work-format/annotations";
import type { AnnotationsState } from "../../annotations.ts";
import { BROWSER_COPY } from "../../browser.ts";
import { BROWSER_WIDTH, paneWidthFor } from "../../pane-width.ts";
import type { UatAnswer } from "../../uat.ts";
import { attachFor, sentOf, tracked, type Owners } from "../../uat-annotations.ts";
import { BrowserHostContext } from "../browser/browser-context.tsx";
import { BrowserPane } from "../browser/BrowserPane.tsx";
import { Button } from "../controls/Button.tsx";
import { PaneHandle, useMeasuredWidth } from "../work/PaneHandle.tsx";

export interface UatPreviewOptions {
  /** The project's folder; null when there is none. */
  dir: string | null;
  /** The feature being run: its dev server is the one shown. */
  id: string;
  /** Whether the run shows the preview: the project has a dev server Featra can start, and a scenario is open. */
  on: boolean;
  /** The scenario open now, by its key (`scenarioKey`); null when none is. */
  open: string | null;
}

/** A run's call that takes annotations: what it sends them with, and its answer. */
export type Attaching = (
  kind: "fail" | "feedback",
  highest: number,
  send: (annotations: SentAnnotation[]) => Promise<UatAnswer>,
) => Promise<UatAnswer>;

/**
 * The preview beside a UAT run's scenarios (STORY-96, ADR 0065): the feature's running app in the Browser pane, docked
 * at the right of the run as it docks beside Work, its dev server started when the pane opens and its note shown when
 * it can't start. Each annotation made in it belongs to the scenario open when it was made (`uat-annotations.ts`), and
 * `attaching` takes that scenario's to go with its Fail or with feedback. What a call took and couldn't send is held,
 * and goes with the next call of the kind for that scenario. Closed, the pane gives way to the checklist alone until
 * the run's Browser opens it again.
 */
export function useUatPreview({ dir, id, on, open }: UatPreviewOptions) {
  const browser = useContext(BrowserHostContext);
  const shows = on && browser !== null && dir !== null;
  const splitRef = useRef<HTMLDivElement>(null);
  const split = useMeasuredWidth(splitRef);
  const [closed, setClosed] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const [unsent, setUnsent] = useState(0);
  const [asking, setAsking] = useState(false);
  const paneId = useId();
  const owners = useRef<Owners>(new Map());
  const page = useRef<{ key: string; ids: string[] } | null>(null);
  const held = useRef(new Map<string, SentAnnotation[]>());
  // The scenario open now, as an annotation the pane reports belongs to it.
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  }, [open]);

  const onAnnotations = useCallback((key: string, state: AnnotationsState) => {
    const ids = state.list.map((a) => a.id);
    owners.current = tracked(owners.current, ids, openNow.current);
    page.current = { key, ids };
  }, []);

  const closeNow = () => {
    setClosed(true);
    setAsking(false);
    setUnsent(0);
    owners.current = new Map();
    page.current = null;
  };
  const close = () => (unsent > 0 ? setAsking(true) : closeNow());

  const attaching: Attaching = async (kind, highest, send) => {
    const scenario = openNow.current;
    const hold = `${kind}\u0000${scenario ?? ""}`;
    const before = held.current.get(hold) ?? [];
    const at = page.current;
    const { ids, first } = attachFor(owners.current, at?.ids ?? [], kind, scenario, { highest, held: before });
    const taken =
      at && browser && ids.length
        ? await browser.host.takeAnnotations(at.key, first, ids).then(
            (t) => sentOf(t, first),
            () => [],
          )
        : [];
    const annotations = [...before, ...taken];
    const answer = await send(annotations);
    if (answer.ok) held.current.delete(hold);
    else if (annotations.length) held.current.set(hold, annotations);
    return answer;
  };

  const width = paneWidthFor(dragged ?? browser?.width.chosen ?? null, split, BROWSER_WIDTH);
  const pane =
    shows && !closed && browser && dir ? (
      <>
        <PaneHandle
          width={width}
          split={split}
          spec={BROWSER_WIDTH}
          label={BROWSER_COPY.resize}
          paneId={paneId}
          onMove={setDragged}
          onChoose={(w) => {
            setDragged(null);
            browser.width.choose(w);
          }}
          onClose={close}
        />
        <BrowserPane
          browser={browser}
          dir={dir}
          id={id}
          paneId={paneId}
          width={width}
          onClose={close}
          onUnsent={setUnsent}
          closeAsk={asking ? { confirm: closeNow, cancel: () => setAsking(false) } : null}
          onAnnotations={onAnnotations}
          focusOnOpen={false}
        />
      </>
    ) : null;
  const reopen =
    shows && closed ? (
      <Button aria-expanded={false} onClick={() => setClosed(false)}>
        {BROWSER_COPY.open}
      </Button>
    ) : null;
  return { splitRef, pane, reopen, attaching, shows };
}
