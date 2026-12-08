import { isUatStuck, UAT_COPY } from "@featra/work-format/uat";
import { Button } from "../controls/Button.tsx";
import { Page, PageHeader } from "../Page.tsx";
import { useUatNav, type UatFeature } from "./uat-nav.tsx";
import { UatStuck } from "./UatStuck.tsx";

const BACK = "Back";

/**
 * A feature's UAT run (STORY-93): its scenarios, read-only, each with its steps, what the user should see and the story
 * it comes from, and the way back to the feature's card. Passing and failing them is STORY-94's.
 */
export function UatRun({ feature, onBack }: { feature: UatFeature; onBack: () => void }) {
  const nav = useUatNav();
  const { status, scenarios } = feature.uat;
  return (
    <Page className="uat" labelledBy="uat-run-title" data-view="uat" data-run={feature.id}>
      <PageHeader
        id="uat-run-title"
        title={`${feature.id}: ${feature.title}`}
        description={status === "ready" ? UAT_COPY.count(scenarios.length) : UAT_COPY.status[status]}
        lead={<Button onClick={onBack}>{BACK}</Button>}
        actions={nav && <Button onClick={() => nav.openCard(feature.id)}>{UAT_COPY.openCard}</Button>}
      />
      {isUatStuck(status) ? (
        <UatStuck id={feature.id} status={status} />
      ) : scenarios.length === 0 ? (
        <p className="meta">{UAT_COPY.noScenarios}</p>
      ) : (
        <ol className="uat-scenarios">
          {scenarios.map((s, i) => (
            // A scenario has no id of its own, and two may share a title: its place names it in this read-only list.
            // oxlint-disable-next-line react/no-array-index-key
            <li key={i} className="uat-scenario">
              <h3 className="uat-scenario-title">{s.title}</h3>
              <p className="meta">{UAT_COPY.from(s.story)}</p>
              <h4 className="uat-label">{UAT_COPY.steps}</h4>
              <ol className="uat-steps">
                {s.steps.map((step, n) => (
                  // Steps may repeat; their place is their identity.
                  // oxlint-disable-next-line react/no-array-index-key
                  <li key={n}>{step}</li>
                ))}
              </ol>
              <h4 className="uat-label">{UAT_COPY.expected}</h4>
              <p className="uat-expected">{s.expected}</p>
            </li>
          ))}
        </ol>
      )}
    </Page>
  );
}
