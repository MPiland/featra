import { useEffect, useMemo, useRef } from "react";
import { REVIEW_COPY, type FeatureReview, type ReviewItem } from "@featra/work-format/review";
import { CARD_COPY, type CardView } from "../../card-pane.ts";
import type { WorkBridge } from "../../work-list.ts";
import { EvidenceContext } from "./AcEvidence.tsx";
import { FeatureEnd } from "./FeatureEnd.tsx";
import { ChangesAsked, NotYet } from "./FeatureChanges.tsx";
import { ExternalLink } from "../ExternalLink.tsx";
import { DiffLine, ReviewItemCard } from "./ReviewItem.tsx";
import { StoryChecks } from "./StoryChecks.tsx";
import { StoryPr } from "./StoryPr.tsx";
import { useReview } from "./useReview.ts";
import { Button } from "../controls/Button.tsx";
import { BackIcon } from "../icons.tsx";
import { Page, PageHeader } from "../Page.tsx";

type Actions = Pick<
  WorkBridge,
  "rerunFeatureChecks" | "createFeaturePr" | "approveFeature" | "mergeFeature" | "askChanges" | "dismissChanges"
>;

function Items({ title, items, empty }: { title: string; items: ReviewItem[]; empty?: string }) {
  if (items.length === 0 && !empty) return null;
  return (
    <section className="card-sec rv-sec" aria-label={title}>
      <h3 className="sh">
        <span>{title}</span>
      </h3>
      {items.length === 0 ? (
        <p className="meta">{empty}</p>
      ) : (
        <ul className="rv-items">
          {items.map((i) => (
            <ReviewItemCard key={i.view.id} item={i} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The feature as its PR section shows it: once the feature merged, its PR reads Merged, as the card's merge record says,
 * since the server stops reading the PR of a merged feature. That its base only seems to have reverted it is said once,
 * by Approve.
 */
function prView(review: FeatureReview): CardView {
  const { feature, approval } = review;
  if (approval?.acceptOnly && feature.prState) {
    const { reverted: _, stageNote: __, ...pr } = feature.prState;
    return { ...feature, prState: pr };
  }
  if (approval?.step !== "merged" || !feature.pr) return feature;
  const pr = feature.prState ?? { status: null, create: false, opening: false, note: null };
  return { ...feature, prState: { ...pr, status: { state: "merged", checks: pr.status?.checks ?? "none" } } };
}

/** The whole review, below its title. */
function ReviewBody({ review, dir, work }: { review: FeatureReview; dir: string; work: Actions }) {
  const { feature, progress, breakdown, scope, summary } = review;
  const id = feature.id;
  const pr = prView(review);
  return (
    <>
      <div className="rv-meta rv-facts">
        <span>{progress.label}</span>
        {breakdown && <span>{breakdown}</span>}
        {scope.added > 0 && <span className="scope-added">{scope.addedBreakdown}</span>}
        {scope.openBugs > 0 && <span className="scope-bugs">{REVIEW_COPY.openBugs(scope.openBugs)}</span>}
        <DiffLine diff={review.diff} />
        {review.files && (
          <ExternalLink
            url={review.files}
            label={REVIEW_COPY.filesChanged}
            name={`${REVIEW_COPY.filesChanged}: ${id}`}
          />
        )}
      </div>
      {feature.unread && (
        // Only shown (BUG-157): what is on the screen stays, with why nothing can be done here.
        <p className="meta" role="status">
          {feature.readOnly}
        </p>
      )}
      <FeatureEnd
        id={id}
        approval={review.approval}
        actions={{ approve: () => work.approveFeature(dir, id), merge: () => work.mergeFeature(dir, id) }}
      >
        <NotYet onSend={(reason) => work.askChanges(dir, id, reason)} />
      </FeatureEnd>
      {review.approval?.step !== "merged" && (
        // A merged feature takes no changes: its history keeps the round, the screen stops asking.
        <ChangesAsked
          changes={review.changes}
          onDismiss={feature.unread ? undefined : () => work.dismissChanges(dir, id)}
        />
      )}
      {summary && (
        // Only when the Dev Lead wrote one: no heading stands empty.
        <section className="card-sec rv-summary" aria-label={REVIEW_COPY.summary}>
          <h3 className="sh">
            <span>{REVIEW_COPY.summary}</span>
            <span className="rv-by">{REVIEW_COPY.byLead}</span>
          </h3>
          <p className="rv-summary-text">{summary.text}</p>
        </section>
      )}
      {feature.checks ? (
        <StoryChecks
          checks={feature.checks}
          readOnly={feature.unread === true}
          onRerun={() => work.rerunFeatureChecks(dir, id)}
        />
      ) : (
        // With a PR, its checks are the feature's checks, on the PR line: no empty Checks section contradicts them.
        !feature.pr && (
          <section className="card-sec" aria-label={CARD_COPY.checks.title}>
            <h3 className="sh">
              <span>{CARD_COPY.checks.title}</span>
            </h3>
            <p className="checks-status meta">{CARD_COPY.checks.none}</p>
          </section>
        )
      )}
      {(feature.pr || feature.prState) && <StoryPr view={pr} onCreate={() => work.createFeaturePr(dir, id)} />}
      <Items title={REVIEW_COPY.stories} items={review.stories} empty={REVIEW_COPY.noStories} />
      <Items title={REVIEW_COPY.bugs} items={review.bugs} />
    </>
  );
}

/**
 * A feature's review screen (STORY-69): the whole feature on one screen, built by the server from its cards and git
 * at no token cost, and live while open, with Approve, which accepts and merges it (STORY-70), and Not yet, which asks the
 * Dev Lead for changes first (STORY-71). Back returns to the Work list.
 */
export function ReviewScreen({
  work,
  dir,
  id,
  onBack,
}: {
  work: WorkBridge;
  dir: string;
  id: string;
  onBack: () => void;
}) {
  const { review, loading, error } = useReview(work, dir, id);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const evidence = useMemo(() => ({ dir, work, revision: review }), [dir, work, review]);
  return (
    <EvidenceContext.Provider value={evidence}>
      <Page className="review-screen" label={REVIEW_COPY.reviewOf(id)} busy={loading} data-view="review">
        <PageHeader
          id="review-title"
          headingRef={heading}
          lead={
            <Button variant="ghost" size="sm" onClick={onBack}>
              <BackIcon />
              {REVIEW_COPY.back}
            </Button>
          }
          title={review ? REVIEW_COPY.title(id, review.feature.title) : REVIEW_COPY.reviewOf(id)}
        />
        {error && (
          <p className="work-error" role="alert">
            {error}
          </p>
        )}
        {review ? (
          <ReviewBody review={review} dir={dir} work={work} />
        ) : (
          <p className="meta">{loading ? REVIEW_COPY.loading : REVIEW_COPY.gone}</p>
        )}
      </Page>
    </EvidenceContext.Provider>
  );
}
