import { LADDER_LABELS, type EvidenceLadder } from "@featra/work-format/evidence-ladder";
import { stepTone } from "@featra/work-format/status-tones";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import { CheckIcon, CircleIcon } from "../icons.tsx";

/**
 * The evidence ladder as a stepper (STORY-79): Reported, Verified, Proven, Accepted in order, each lit in its tone when
 * the card holds it, the highest held marked as the current step. It leads the card pane's header.
 */
export function LadderStepper({ ladder }: { ladder: EvidenceLadder }) {
  return (
    <ol className="ladder" aria-label={EVIDENCE_COPY.ladder}>
      {ladder.steps.map(({ step, held }) => (
        <li
          key={step}
          className={`ladder-step tone-${stepTone(ladder, step)}`}
          aria-current={ladder.level === step ? "step" : undefined}
        >
          {held ? <CheckIcon /> : <CircleIcon />}
          <span>{LADDER_LABELS[step]}</span>
          <span className="sr-only">{held ? EVIDENCE_COPY.yes : EVIDENCE_COPY.no}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The ladder on a story's Work row (STORY-79): four pips before its title, lit in their tones, that say the steps held
 * to a screen reader, and the highest with the proven count on hover.
 */
export function LadderPips({ ladder }: { ladder: EvidenceLadder }) {
  const { level, proven } = ladder;
  return (
    <span className="ladder-pips" data-tip={EVIDENCE_COPY.rowTip(level, proven.done, proven.total)}>
      {ladder.steps.map(({ step }) => (
        <i key={step} className={`tone-${stepTone(ladder, step)}`} aria-hidden="true" />
      ))}
      <span className="sr-only">{EVIDENCE_COPY.rowHeld(ladder.steps.filter((s) => s.held).map((s) => s.step))}</span>
    </span>
  );
}
