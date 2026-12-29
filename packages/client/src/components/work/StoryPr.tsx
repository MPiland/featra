import { CARD_COPY, PR_COPY, type CardView, type ReviewResult } from "../../card-pane.ts";
import { PrChip } from "./PrChip.tsx";
import { useAction, type Action } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/**
 * The card's PR section (STORY-11): the PR chip once the story has a PR; while it has none, Create PR when GitHub is
 * usable and the story is in review in its worktree, "Opening PR…" while Featra pushes and opens it, and why the last
 * try failed, or its branch wasn't sent to the PR it has (BUG-117); and what CI's test report didn't prove for the PR's
 * head (STORY-57). `action` is Create PR's state when the card shares it with a gap (STORY-79); while the gap offers it
 * (`offer` false), the button and its refusal show there.
 * A PR that went into another branch than the feature's (BUG-104), or was closed with its branch gone (BUG-117), stays
 * shown, beside what a story without one gets. So does a feature's that main reverted since, which is said without a PR
 * too (BUG-124).
 */
export function StoryPr({
  view,
  onCreate,
  action,
  offer = true,
}: {
  view: CardView;
  onCreate: () => Promise<ReviewResult>;
  action?: Action;
  offer?: boolean;
}) {
  const own = useAction();
  const { busy, error, run } = action ?? own;
  const pr = view.prState;
  const opening = busy || pr?.opening === true;
  const lacksPr = !view.pr || pr?.status?.elsewhere !== undefined || pr?.create === true || opening;
  return (
    <section className="card-sec" aria-label={CARD_COPY.pr}>
      <h3 className="sh">
        <span>{CARD_COPY.pr}</span>
        {lacksPr && pr?.create && offer && (
          <Button size="sm" disabled={opening} onClick={() => void run(onCreate)}>
            {PR_COPY.create}
          </Button>
        )}
      </h3>
      {view.pr && (
        <p>
          <PrChip url={view.pr} status={pr?.status} />
        </p>
      )}
      {lacksPr && opening && <p role="status">{PR_COPY.opening}</p>}
      {!view.pr && !opening && !pr?.reverted && <p className="meta">{CARD_COPY.none}</p>}
      {/* Why the PR's state and the story's stage differ, so they never contradict each other (STORY-79). */}
      {(view.pr || pr?.reverted) && pr?.stageNote && <p className="meta">{pr.stageNote}</p>}
      {pr?.note && <p className="meta">{pr.note}</p>}
      {view.pr && pr?.report && (pr.report.note || pr.report.reasons.length > 0) && (
        <div role="group" aria-label={PR_COPY.report}>
          {pr.report.note && <p className="meta">{pr.report.note}</p>}
          {pr.report.reasons.length > 0 && (
            <ul className="meta">
              {pr.report.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {offer && error && (
        <p className="card-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
