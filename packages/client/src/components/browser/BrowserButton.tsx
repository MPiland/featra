import { useContext } from "react";
import { BROWSER_COPY } from "../../browser.ts";
import type { CardBridge } from "../../card-pane.ts";
import { useCard } from "../work/useCard.ts";
import { OpenBrowserContext } from "./browser-context.tsx";
import { HeadButton } from "../chat/HeadButton.tsx";
import { Button } from "../controls/Button.tsx";
import { BrowserIcon } from "../icons.tsx";

/** Browser (STORY-74): opens a story's or feature's running app in the Browser pane, or closes the pane showing it. */
export function BrowserButton({ id, head = false }: { id: string; head?: boolean }) {
  const opener = useContext(OpenBrowserContext);
  if (!opener) return null;
  const shown = opener.shown === id;
  const toggle = {
    "aria-expanded": shown,
    "aria-controls": shown ? opener.paneId : undefined,
    onClick: () => opener.toggle(id),
  };
  if (head) return <HeadButton {...toggle} icon={<BrowserIcon />} words={BROWSER_COPY.open} />;
  return (
    <Button size="sm" {...toggle}>
      {BROWSER_COPY.open}
    </Button>
  );
}

/**
 * Browser in a chat's header: shown only when the card can be served (its view says `browser`), as the card pane's
 * own Browser is: a story with its own worktree, or a feature in progress.
 */
export function CardBrowserButton({ work, dir, id }: { work: CardBridge; dir: string; id: string }) {
  const { view } = useCard(work, dir, id);
  return view?.browser ? <BrowserButton id={id} head /> : null;
}
