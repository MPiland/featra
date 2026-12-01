import { GAP_COPY, type EvidenceGap, type GapAction } from "@featra/work-format/evidence-ladder";
import type { ReviewResult } from "../../card-pane.ts";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import { Button } from "../controls/Button.tsx";
import { useAction } from "./useAction.ts";

/** The gap actions this list runs itself; Accept and Send back are the action bar's own, which a gap points to. */
export type GapRunners = Partial<Record<GapAction, () => Promise<ReviewResult>>>;

/**
 * What a story in review is missing on its evidence ladder (STORY-79), one line per step, each with the action that
 * supplies it: Run checks and Create PR here, the same calls as the checks and PR sections; Accept and Send back stay in
 * the action bar, which the line names.
 */
export function EvidenceGaps({ gaps, runners }: { gaps: readonly EvidenceGap[]; runners: GapRunners }) {
  const { busy, error, run } = useAction();
  if (gaps.length === 0) return null;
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
                <Button size="sm" disabled={busy} onClick={() => void run(runner)}>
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
