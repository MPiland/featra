import { useState } from "react";
import {
  isUatStuck,
  nextScenario,
  resumeAt,
  UAT_COPY,
  uatProgress,
  type FeatureUat,
  type Scenario,
  type ScenarioResult,
} from "@featra/work-format/uat";
import { Button } from "../controls/Button.tsx";
import { CheckIcon, CircleIcon, CloseIcon, WarningIcon } from "../icons.tsx";
import { Page, PageHeader } from "../Page.tsx";
import { useUatNav, type UatFeature } from "./uat-nav.tsx";
import { UatStuck } from "./UatStuck.tsx";

const BACK = "Back";

/** What the header says under the title: where the run stands once there are scenarios, else where the feature does. */
function summary({ status, scenarios }: FeatureUat): string {
  if (status !== "ready" || scenarios.length === 0) return UAT_COPY.status[status];
  const { passed, failed, total } = uatProgress(scenarios);
  const progress = UAT_COPY.progress(passed, total);
  return failed > 0 ? `${progress} · ${UAT_COPY.failedCount(failed)}` : progress;
}

/** A scenario's mark in the list: passed, failed, or not run yet. */
function Mark({ result }: { result: ScenarioResult | undefined }) {
  const icon = result === "passed" ? <CheckIcon /> : result === "failed" ? <CloseIcon /> : <CircleIcon />;
  return (
    <span className="uat-mark" data-result={result ?? "none"}>
      {icon}
      <span className="sr-only">{result ? UAT_COPY.result[result] : UAT_COPY.notRun}</span>
    </span>
  );
}

/** The merge once every scenario passed: on its way, merged, or stopped by failed checks; with why, or what stays to do. */
function MergeNote({ merge }: { merge: NonNullable<FeatureUat["merge"]> }) {
  const failed = merge.state === "failed";
  return (
    <p className="uat-merge" data-merge={merge.state} role="status">
      {failed ? <WarningIcon /> : <CheckIcon />}
      <span>
        {UAT_COPY.merge[merge.state](merge.base)}
        {!failed && merge.reason && ` ${merge.reason}`}
      </span>
    </p>
  );
}

interface CurrentProps {
  scenario: Scenario;
  /** The run took its last result: a click can't change it. */
  closed: boolean;
  busy: boolean;
  onResult: (result: ScenarioResult) => void;
}

/** The scenario being run: its steps, what the user should see, and Pass and Fail. */
function Current({ scenario: s, closed, busy, onResult }: CurrentProps) {
  return (
    <section className="uat-current" aria-labelledby="uat-current-title">
      <h3 id="uat-current-title" className="uat-scenario-title">
        {s.title}
      </h3>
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
      <div className="uat-verdict" data-actions="uat-verdict">
        <Button
          variant={s.result === "passed" ? "primary" : "secondary"}
          aria-pressed={s.result === "passed"}
          disabled={closed || busy}
          onClick={() => onResult("passed")}
        >
          {UAT_COPY.pass}
        </Button>
        <Button
          variant={s.result === "failed" ? "danger" : "secondary"}
          aria-pressed={s.result === "failed"}
          disabled={closed || busy}
          onClick={() => onResult("failed")}
        >
          {UAT_COPY.fail}
        </Button>
      </div>
    </section>
  );
}

/**
 * A feature's UAT run (STORY-93, STORY-94): the scenarios on one side, each with its result; on the other, the one
 * being run, as a checklist with Pass and Fail. Each click is saved on the feature's card, and the run goes on to the
 * next scenario not run; opened again, it picks up where the user left off. Once every scenario passed, the feature is
 * accepted and merges on its own: the run says how that stands.
 */
export function UatRun({ feature, onBack }: { feature: UatFeature; onBack: () => void }) {
  const nav = useUatNav();
  const { status, scenarios, merge } = feature.uat;
  const [current, setCurrent] = useState(() => resumeAt(scenarios));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = scenarios[current] ?? scenarios[0];
  const at = shown === scenarios[current] ? current : 0;

  /** Shows scenario `i`; an error about another one no longer applies. */
  function pick(i: number) {
    setError(null);
    setCurrent(i);
  }

  async function record(result: ScenarioResult) {
    if (!nav || !shown) return;
    setBusy(true);
    setError(null);
    const r = await nav.result(feature.id, at, shown.title, result);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setCurrent(
      nextScenario(
        scenarios.map((s, i) => (i === at ? { ...s, result } : s)),
        at,
      ),
    );
  }

  return (
    <Page className="uat uat-run-page" labelledBy="uat-run-title" data-view="uat" data-run={feature.id}>
      <PageHeader
        id="uat-run-title"
        title={`${feature.id}: ${feature.title}`}
        description={summary(feature.uat)}
        lead={<Button onClick={onBack}>{BACK}</Button>}
        actions={nav && <Button onClick={() => nav.openCard(feature.id)}>{UAT_COPY.openCard}</Button>}
      />
      {merge && <MergeNote merge={merge} />}
      {isUatStuck(status) ? (
        <UatStuck id={feature.id} status={status} />
      ) : !shown ? (
        <p className="meta">{UAT_COPY.noScenarios}</p>
      ) : (
        <div className="uat-run">
          <nav className="uat-run-list" aria-label={UAT_COPY.scenarios}>
            <ol className="uat-scenarios">
              {scenarios.map((s, i) => (
                // A scenario has no id of its own, and two may share a title: its place in the run names it.
                // oxlint-disable-next-line react/no-array-index-key
                <li key={i}>
                  <button
                    type="button"
                    className="uat-scenario"
                    data-control="nav"
                    aria-current={i === at ? "step" : undefined}
                    onClick={() => pick(i)}
                  >
                    <Mark result={s.result} />
                    <span className="uat-scenario-name">{s.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="uat-run-main">
            {error && (
              <p className="uat-error" role="alert">
                {error}
              </p>
            )}
            <Current scenario={shown} closed={merge !== undefined} busy={busy} onResult={(r) => void record(r)} />
          </div>
        </div>
      )}
    </Page>
  );
}
