import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { BROWSER_COPY } from "../../browser.ts";
import { BROWSER_WIDTH, PANE_WIDTH, paneWidthFor } from "../../pane-width.ts";
import { PaneHandle } from "../work/PaneHandle.tsx";
import { BrowserHostContext, type BrowserOpener } from "./browser-context.tsx";
import type { SendTo } from "./AnnotationSend.tsx";
import { BrowserPane } from "./BrowserPane.tsx";

/**
 * The Browser pane docked at the right of Work or of a chat (STORY-74, ADR 0047), beside the card pane when that is
 * open: its handle, then the pane, at the width the user chose, fitted to the area so the card pane and the list keep
 * their minimums. The host passes `reserve` to `useDockedPane`, and renders `pane(split)` after the card pane. `sendTo`
 * is where the pane's Send puts its annotations (STORY-76).
 */
export function useBrowserDock(dir: string, cardOpen: boolean, sendTo?: SendTo) {
  const browser = useContext(BrowserHostContext);
  const [shown, setShown] = useState<string | null>(null);
  // The width while the handle is dragged; kept in the UI state when the drag ends.
  const [dragged, setDragged] = useState<number | null>(null);
  // Where focus goes back to when the pane closes: what opened it.
  const opener = useRef<HTMLElement | null>(null);
  const paneId = useId();
  // The area the Browser pane may take: the card pane, when open, keeps its minimum.
  const areaOf = (split: number) => split - (cardOpen ? PANE_WIDTH.min : 0);
  const chosen = dragged ?? browser?.width.chosen ?? null;
  const widthIn = (split: number) => paneWidthFor(chosen, areaOf(split), BROWSER_WIDTH);
  const reserve = (split: number) => (shown && browser ? widthIn(split) : 0);

  // The pane's unsent annotations (STORY-75): closing it with any asks first, and `asking` is what goes ahead does.
  const [unsent, setUnsent] = useState(0);
  const [asking, setAsking] = useState<(() => void) | null>(null);
  const guarded = useCallback(
    (go: () => void) => {
      if (unsent > 0) setAsking(() => go);
      else go();
    },
    [unsent],
  );
  const closeNow = useCallback(() => {
    setShown(null);
    setUnsent(0);
    const to = opener.current;
    opener.current = null;
    if (to?.isConnected) to.focus();
  }, []);
  const close = useCallback(() => guarded(closeNow), [guarded, closeNow]);
  const toggle = useCallback(
    (id: string) => {
      if (shown === id) return close();
      const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      guarded(() => {
        opener.current = from;
        setUnsent(0);
        setShown(id);
      });
    },
    [shown, close, guarded],
  );
  const closeAsk = asking
    ? {
        confirm: () => {
          setAsking(null);
          asking();
        },
        cancel: () => setAsking(null),
      }
    : null;
  // An agent asks for this project's pane on its story (STORY-40): it opens when none is open.
  const host = browser?.host;
  useEffect(
    () => host?.onAgentOpen((target) => target.dir === dir && setShown((now) => now ?? target.id)),
    [host, dir],
  );
  const openerValue = useMemo<BrowserOpener | null>(
    () => (browser ? { shown, paneId, toggle } : null),
    [browser, shown, paneId, toggle],
  );

  const pane = (split: number) => {
    if (!shown || !browser) return null;
    const width = widthIn(split);
    return (
      <>
        <PaneHandle
          width={width}
          split={areaOf(split)}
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
          key={shown}
          browser={browser}
          dir={dir}
          id={shown}
          paneId={paneId}
          width={width}
          onClose={close}
          onUnsent={setUnsent}
          closeAsk={closeAsk}
          sendTo={sendTo}
        />
      </>
    );
  };
  return { opener: openerValue, reserve, pane };
}
