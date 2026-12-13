import { CARD_COPY } from "../../card-pane.ts";
import type { CardView, ReviewResult } from "../../card-pane.ts";
import { useAction, type Action } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/**
 * A story's checks on this computer (STORY-56): whether they are running, how the last run ended with the failing
 * output when it failed, and Re-run. Absent when CI runs them (the card has no checks then). `action` is the run's state
 * when the card shares it with a gap's Run checks (STORY-79); while the gap offers it (`offer` false), Re-run and its
 * refusal show there, not here.
 */
export function StoryChecks({
  checks,
  readOnly,
  onRerun,
  action,
  offer = true,
}: {
  checks: NonNullable<CardView["checks"]>;
  readOnly: boolean;
  onRerun: () => Promise<ReviewResult>;
  action?: Action;
  offer?: boolean;
}) {
  const own = useAction();
  const { busy, error, run } = action ?? own;
  const { running, idle, last, note, where } = checks;
  const failed = last !== null && !last.passed && !running;
  const status = running
    ? CARD_COPY.checks.running
    : last
      ? last.passed
        ? CARD_COPY.checks.passed
        : CARD_COPY.checks.failed
      : (idle ?? CARD_COPY.checks.none);
  return (
    <section className="card-sec" aria-label={CARD_COPY.checks.title}>
      <h3 className="sh">
        <span>{CARD_COPY.checks.title}</span>
        {!readOnly && offer && (
          <Button size="sm" disabled={busy || running} onClick={() => void run(onRerun)}>
            {CARD_COPY.checks.rerun}
          </Button>
        )}
      </h3>
      <p className={failed ? "checks-status bad" : "checks-status"} role="status">
        {status}
        {last && !running && <code title={last.command}>{last.command}</code>}
      </p>
      {where && <p className="meta">{where}</p>}
      {note && <p className="meta">{note}</p>}
      {offer && error && (
        <p className="card-error" role="alert">
          {error}
        </p>
      )}
      {failed && (
        <pre className="checks-output" aria-label={CARD_COPY.checks.output}>
          {last.output}
        </pre>
      )}
    </section>
  );
}
