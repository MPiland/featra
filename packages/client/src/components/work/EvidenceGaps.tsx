import { useEffect, useRef, useState } from "react";
import { GAP_COPY, type EvidenceGap, type GapAction } from "@featra/work-format/evidence-ladder";
import type { ReviewResult } from "../../card-pane.ts";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import { Button } from "../controls/Button.tsx";
import { ConfirmAsk } from "./ConfirmAsk.tsx";
import type { Action } from "./useAction.ts";

export interface GapRunner {
  action: Action;
  call: () => Promise<ReviewResult>;
  /** What is asked before it runs; left out, it runs at once. */
  confirm?: { ask: string; after: string; go: string };
  /** Called once it worked, for focus: its line goes, the button with it. */
  onDone?: () => void;
}

/**
 * The gap actions this list runs itself, each with the action state it shares with the section that also offers it
 * (the checks section's Re-run, the PR section's Create PR), so one run is in flight at a time wherever it started.
 * Accept and Send back are the action bar's own, which a gap points to.
 */
export type GapRunners = Partial<Record<GapAction, GapRunner>>;

/** The actions the gaps offer here: while a gap offers one, its section leaves out its own copy (one place each). */
export const gapOffers = (gaps: readonly EvidenceGap[], runners: GapRunners): ReadonlySet<GapAction> =>
  new Set(gaps.flatMap((g) => (g.action && runners[g.action] ? [g.action] : [])));

/**
 * A gap's button; one that asks first (Mark done anyway, BUG-133) has its question in its place until the user answers
 * and it has run. Focus goes back to the button on Cancel or a refusal.
 */
function GapButton({ name, runner }: { name: string; runner: GapRunner }) {
  const { action, call, confirm, onDone } = runner;
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (asking || !back.current) return;
    back.current = false;
    button.current?.focus();
  }, [asking]);
  const close = () => {
    back.current = true;
    setAsking(false);
  };
  const run = async () => {
    if (!(await action.run(call))) return close();
    setAsking(false);
    onDone?.();
  };
  if (!confirm || !asking)
    return (
      <Button
        ref={button}
        size="sm"
        disabled={action.busy}
        onClick={() => {
          if (confirm) {
            action.clear();
            setAsking(true);
          } else void run();
        }}
      >
        {name}
      </Button>
    );
  return (
    <ConfirmAsk
      label={name}
      cancel={EVIDENCE_COPY.cancel}
      // While it runs it can't be taken back.
      onCancel={() => !action.busy && close()}
      actions={
        <Button aria-disabled={action.busy} onClick={() => !action.busy && void run()}>
          {confirm.go}
        </Button>
      }
    >
      <p>{confirm.ask}</p>
      <p className="meta">{confirm.after}</p>
    </ConfirmAsk>
  );
}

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
                <GapButton key={gap.action} name={GAP_COPY.actions[gap.action]} runner={runner} />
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
