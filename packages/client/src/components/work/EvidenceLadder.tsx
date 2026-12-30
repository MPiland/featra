import { evidenceMeaning, LADDER_LABELS, type EvidenceLadder } from "@featra/work-format/evidence-ladder";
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
          className={`ladder-step evidence-word tone-${stepTone(ladder, step)}`}
          data-tip={evidenceMeaning(LADDER_LABELS[step]) ?? undefined}
          aria-current={ladder.level === step ? "step" : undefined}
        >
          {held ? <CheckIcon /> : <CircleIcon />}
          <span className="ladder-label">{LADDER_LABELS[step]}</span>
          <span className="sr-only">{held ? EVIDENCE_COPY.yes : EVIDENCE_COPY.no}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The ladder on a story's Work row (STORY-79): four pips before its title, lit in their tones (a claim, Reported alone,
 * also has its own shape, so it isn't told by colour only), and the highest with the proven count on hover. The steps
 * reached and the proven count are said in words too, under `id`: the row's open button names it as its description,
 * so keyboard and screen reader users hear it.
 */
export function LadderPips({ ladder, id }: { ladder: EvidenceLadder; id?: string }) {
  const { level, proven } = ladder;
  return (
    <span className="ladder-pips" data-tip={EVIDENCE_COPY.rowTip(level, proven.done, proven.total, ladder.unverified)}>
      {ladder.steps.map(({ step }) => (
        <i key={step} className={`tone-${stepTone(ladder, step)}`} aria-hidden="true" />
      ))}
      <span id={id} className="sr-only">
        {EVIDENCE_COPY.rowHeld(
          ladder.steps.filter((s) => s.held).map((s) => s.step),
          proven.done,
          proven.total,
        )}
      </span>
    </span>
  );
}
