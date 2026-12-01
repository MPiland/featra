import { GAP_COPY, type EvidenceGap, type GapAction } from "@featra/work-format/evidence-ladder";
import type { ReviewResult } from "../../card-pane.ts";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import { Button } from "../controls/Button.tsx";
import type { Action } from "./useAction.ts";

/**
 * The gap actions this list runs itself, each with the action state it shares with the section that also offers it
 * (the checks section's Re-run, the PR section's Create PR), so one run is in flight at a time wherever it started.
 * Accept and Send back are the action bar's own, which a gap points to.
 */
export type GapRunners = Partial<Record<GapAction, { action: Action; call: () => Promise<ReviewResult> }>>;

/** The actions the gaps offer here: while a gap offers one, its section leaves out its own copy (one place each). */
export const gapOffers = (gaps: readonly EvidenceGap[], runners: GapRunners): ReadonlySet<GapAction> =>
  new Set(gaps.flatMap((g) => (g.action && runners[g.action] ? [g.action] : [])));

/**
 * What a story in review is missing on its evidence ladder (STORY-79), one line per step, each with the action that
 * supplies it: Run checks and Create PR here, the same calls as the checks and PR sections; Accept and Send back stay in
 * the action bar, which the line names. A read-only card's gaps come with no action, so they name none.
 */
export function EvidenceGaps({ gaps, runners }: { gaps: readonly EvidenceGap[]; runners: GapRunners }) {
  if (gaps.length === 0) return null;
  const offered = [...gapOffers(gaps, runners)].flatMap((a) => runners[a] ?? []);
  const error = offered.map((r) => r.action.error).find(Boolean);
  return (
    <div className="ev-gaps" role="group" aria-label={EVIDENCE_COPY.gaps}>
      <ul>
        {gaps.map((gap) => {
          const runner = gap.action ? runners[gap.action] : undefined;
          return (
            <li key={gap.step} className="ev-gap">
              <span>{gap.text}</span>
              {gap.action === "send-back" && <span>{EVIDENCE_COPY.sendBackHint}</span>}
              {gap.action && runner && (
                <Button size="sm" disabled={runner.action.busy} onClick={() => void runner.action.run(runner.call)}>
                  {GAP_COPY.actions[gap.action]}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="card-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
