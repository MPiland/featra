import { useState } from "react";
import type { StaleRow } from "@featra/work-format/work-list";
import { WORK_COPY, type CopyActionResult } from "../../work-list.ts";
import { Button } from "../controls/Button.tsx";

/** What an action on a copy of card `cardId` was refused with; `applied` when only the copy stayed. */
interface Said {
  cardId: string;
  error: string;
  applied: boolean;
}

export interface StaleCopiesProps {
  stale: readonly StaleRow[];
  onApply: (key: string) => Promise<CopyActionResult>;
  onDiscard: (key: string) => Promise<CopyActionResult>;
}

/**
 * Each uncommitted edit to a copy that is not the owner's: the user applies it to the owner or discards it. A copy that
 * stayed once its edit was applied is as the owner's now, so its row goes; what was said of it stays until Dismiss.
 */
export function StaleCopies({ stale, onApply, onDiscard }: StaleCopiesProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, Said>>({});
  const without = (key: string) => (e: Record<string, Said>) =>
    Object.fromEntries(Object.entries(e).filter(([k]) => k !== key));
  const stayed = Object.entries(errors).filter(([key, e]) => e.applied && !stale.some((s) => s.key === key));
  if (!stale.length && !stayed.length) return null;
  const run = async ({ key, cardId }: StaleRow, action: (key: string) => Promise<CopyActionResult>) => {
    setBusy(key);
    const result = await action(key);
    setBusy(null);
    setErrors((e) =>
      result.ok
        ? without(key)(e)
        : { ...without(key)(e), [key]: { cardId, error: result.error, applied: result.applied === true } },
    );
  };
  return (
    <ul className="stale-copies" aria-label={WORK_COPY.stale}>
      {stale.map((s) => (
        <li key={s.key} className="stale-copy" aria-busy={busy === s.key} data-card={s.cardId}>
          <p>
            <strong>
              {s.cardId} · {WORK_COPY.stale}
            </strong>{" "}
            {WORK_COPY.staleDetail(s.where, s.owner)}
          </p>
          <span className="placeholder-actions">
            {!s.unread && (
              <Button disabled={busy !== null} onClick={() => void run(s, onApply)}>
                {WORK_COPY.apply}
              </Button>
            )}
            <Button variant="danger" disabled={busy !== null} onClick={() => void run(s, onDiscard)}>
              {WORK_COPY.discard}
            </Button>
          </span>
          {errors[s.key] && (
            <p className="stale-error" role="alert">
              {errors[s.key]?.error}
            </p>
          )}
        </li>
      ))}
      {stayed.map(([key, { cardId, error }]) => (
        <li key={key} className="stale-copy" data-card={cardId}>
          <p role="alert">
            <strong>{cardId}</strong> {error}
          </p>
          <Button label={WORK_COPY.dismissOf(cardId)} onClick={() => setErrors(without(key))}>
            {WORK_COPY.dismiss}
          </Button>
        </li>
      ))}
    </ul>
  );
}
