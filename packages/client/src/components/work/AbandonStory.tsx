import { useEffect, useRef, useState } from "react";
import { ABANDON_COPY, atRisk, warningLines, type AbandonWarning } from "@featra/work-format/abandon-copy";
import type { AbandonCheck, MergeResult } from "../../card-pane.ts";
import { ConfirmAsk } from "./ConfirmAsk.tsx";
import { Button } from "../controls/Button.tsx";
import { PrChip } from "./PrChip.tsx";

/** What Abandon calls: the warning for story `id`, then the abandon the user confirmed with its token. */
export interface AbandonActions {
  check: (id: string) => Promise<AbandonCheck>;
  abandon: (id: string, keep: boolean, token: string) => Promise<MergeResult>;
}

export interface AbandonOptions {
  id: string;
  actions: AbandonActions;
  /** Called once the card is discarded, with what couldn't be removed, so the pane around it can close or say so. */
  onDiscarded: (remains: string[]) => void;
  /** Where focus goes back to when the question closes or the abandon is refused: what opened it. */
  focusBack: () => void;
}

/**
 * Abandon for a story that isn't merged or done (STORY-58), offered from the card's More menu (STORY-79): it can't be
 * undone, so `ask` puts the inline question a draft's Reject uses, which says what would be lost (uncommitted files,
 * commits not pushed, the PR it closes) and what goes, and offers Keep as Cancelled or Discard card. A refusal shows in
 * one sentence and focus goes back to what opened it; once abandoned, what couldn't be removed is said in its place.
 */
export function useAbandon({ id, actions, onDiscarded, focusBack }: AbandonOptions) {
  const [warning, setWarning] = useState<AbandonWarning | null>(null);
  const [busy, setBusy] = useState<"checking" | "abandoning" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remains, setRemains] = useState<string[]>([]);
  const back = useRef(false);

  useEffect(() => {
    if (warning === null && busy === null && back.current) {
      back.current = false;
      focusBack();
    }
  }, [warning, busy, focusBack]);

  /** Says why, and puts focus back on what opened it. */
  const refused = (why: unknown) => {
    setError(why instanceof Error ? why.message : String(why));
    back.current = true;
  };

  const ask = async () => {
    if (busy) return;
    setBusy("checking");
    setError(null);
    setRemains([]);
    try {
      const result = await actions.check(id);
      if (result.ok) setWarning(result.warning);
      else refused(result.error);
    } catch (err) {
      refused(err);
    } finally {
      setBusy(null);
    }
  };

  const go = async (keep: boolean) => {
    if (busy || !warning) return;
    setBusy("abandoning");
    setError(null);
    try {
      const result = await actions.abandon(id, keep, warning.token);
      if (!result.ok) refused(result.error);
      else if (keep) setRemains(result.remains);
      else onDiscarded(result.remains);
    } catch (err) {
      refused(err);
    } finally {
      setWarning(null);
      setBusy(null);
    }
  };

  const close = () => {
    back.current = true;
    setWarning(null);
  };

  const lines = warning ? warningLines(warning) : null;
  const panel =
    warning || error || remains.length > 0 || busy === "checking" ? (
      <span className="story-action">
        {busy === "checking" && <span role="status">{ABANDON_COPY.checking}</span>}
        {warning && lines && (
          <ConfirmAsk
            label={ABANDON_COPY.abandon}
            cancel={ABANDON_COPY.cancel}
            onCancel={close}
            actions={
              <>
                <Button aria-disabled={busy !== null} onClick={() => void go(true)}>
                  {busy === "abandoning" ? ABANDON_COPY.abandoning : ABANDON_COPY.keep}
                </Button>
                <Button variant="danger" aria-disabled={busy !== null} onClick={() => void go(false)}>
                  {ABANDON_COPY.discard}
                </Button>
              </>
            }
          >
            <p>{ABANDON_COPY.ask(id)}</p>
            {atRisk(warning) && (
              <>
                <p>{ABANDON_COPY.loses}</p>
                <ul className="meta">
                  {lines.risks.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  {warning.prLeft !== null && (
                    <li>
                      PR <PrChip url={warning.prLeft} /> {ABANDON_COPY.mayStay}
                    </li>
                  )}
                </ul>
              </>
            )}
            <p className="meta">{lines.removes}</p>
          </ConfirmAsk>
        )}
        {error && (
          <span className="card-error" role="alert">
            {error}
          </span>
        )}
        {remains.length > 0 && (
          <span className="meta" role="status">
            {remains.join(" ")}
          </span>
        )}
      </span>
    ) : null;
  return { busy: busy !== null, ask: () => void ask(), panel };
}

export type Abandon = ReturnType<typeof useAbandon>;
