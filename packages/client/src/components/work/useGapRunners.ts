import type { CardBridge } from "../../card-pane.ts";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import type { GapRunners } from "./EvidenceGaps.tsx";
import { useAction } from "./useAction.ts";

/**
 * What the gaps of card `id` run (STORY-79), and the action states of Run checks and Create PR, which its sections share,
 * so one run is in flight wherever it started. Mark done anyway (BUG-133) has no section. `focusPane` takes the focus
 * once it worked, as its button goes.
 */
export function useGapRunners(work: CardBridge, dir: string, id: string, focusPane: () => void) {
  const checks = useAction();
  const pr = useAction();
  const done = useAction();
  const runners: GapRunners = {
    "run-checks": { action: checks, call: () => work.rerunChecks(dir, id) },
    "create-pr": { action: pr, call: () => work.createPr(dir, id) },
    "mark-done": {
      action: done,
      call: () => work.markDone(dir, id),
      confirm: EVIDENCE_COPY.markDone(id),
      onDone: focusPane,
    },
  };
  return { checks, pr, runners };
}
