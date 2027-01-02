import { useState } from "react";
import {
  highestAnnotation,
  inRun,
  isUatStuck,
  nextScenario,
  resumeAt,
  runProgress,
  UAT_COPY,
  type FeatureUat,
  type ScenarioResult,
} from "@featra/work-format/uat";
import type { FailNote, UatAnswer } from "../../uat.ts";
import { scenarioKey } from "../../uat-annotations.ts";
import { UNREAD_COPY } from "../../work-list.ts";
import { Button } from "../controls/Button.tsx";
import { CheckIcon, CircleIcon, CloseIcon, WarningIcon } from "../icons.tsx";
import { Page, PageHeader } from "../Page.tsx";
import { useUatNav, type UatFeature } from "./uat-nav.tsx";
import { UatFailures, UatFeedback } from "./UatBack.tsx";
import { UatCurrent } from "./UatCurrent.tsx";
import { UatStuck } from "./UatStuck.tsx";
import { useUatPreview } from "./useUatPreview.tsx";

const BACK = "Back";

/**
 * What the header says under the title: where the run stands once there are scenarios, else where the feature does. A
 * follow-up run (STORY-95) says which run it is.
 */
function summary({ status, scenarios }: FeatureUat): string {
  if (status !== "ready" || scenarios.length === 0) return UAT_COPY.status[status];
  const { passed, failed, total, run } = runProgress(scenarios);
  const progress = `${run > 1 ? `${UAT_COPY.run(run)} · ` : ""}${UAT_COPY.progress(passed, total)}`;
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

/**
 * A feature's UAT run (STORY-93, STORY-94): the scenarios on one side, each with its result; on the other, the one
 * being run, as a checklist with Pass and Fail. Each click is saved on the feature's card, and the run goes on to the
 * next scenario not run; opened again, it picks up where the user left off. Once every scenario passed, the feature is
 * accepted and merges on its own: the run says how that stands. A Fail says what went wrong, and the run's failures go
 * to the Dev Lead, who says where each went; a follow-up run holds only the scenarios to run again (STORY-95). For a
 * project with a dev server Featra can start (`preview`), the feature's running app is beside the scenarios, and what
 * the user annotates in it goes with the open scenario's Fail or feedback (STORY-96).
 */
export function UatRun(props: { feature: UatFeature; dir: string | null; preview: boolean; onBack: () => void }) {
  const { feature, dir, preview, onBack } = props;
  const nav = useUatNav();
  const { status, scenarios, merge } = feature.uat;
  // Only shown: the run stays as it is, and takes nothing (BUG-157).
  const unread = feature.unread !== undefined;
  // The run going on: each scenario with its place among all of them, which the server names it by.
  const run = inRun(scenarios);
  const list = run.map(({ scenario }) => scenario);
  const [current, setCurrent] = useState(() => resumeAt(list));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the last click said of the failures' send: why it didn't go, or that the card didn't record it.
  const [answer, setAnswer] = useState<UatAnswer | null>(null);
  const shown = run[current] ?? run[0];
  const at = shown === run[current] ? current : 0;
  const open = shown ? scenarioKey(shown.scenario) : null;
  const live = shown !== undefined && !isUatStuck(status);
  const { splitRef, pane, reopen, attaching, passed, held, shows } = useUatPreview({
    dir,
    id: feature.id,
    on: preview && live,
    open,
  });

  /** Shows scenario `i` of the run; an error about another one no longer applies. */
  function pick(i: number) {
    setError(null);
    setCurrent(i);
  }

  async function record(result: ScenarioResult, more?: FailNote): Promise<boolean> {
    if (!nav || !shown) return false;
    setBusy(true);
    setError(null);
    const { index, scenario } = shown;
    const key = open;
    const save = (annotations: FailNote["annotations"] = []) =>
      nav.result(feature.id, index, scenario.title, result, annotations.length ? { ...more, annotations } : more);
    const r = result === "failed" ? await attaching("fail", highestAnnotation(scenarios), save) : await save();
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    // Passed after all: what its Fail took and couldn't send goes with none (STORY-96).
    if (result === "passed") passed(key);
    setAnswer(r);
    setCurrent(
      nextScenario(
        list.map((s, i) => (i === at ? { ...s, result } : s)),
        at,
      ),
    );
    return true;
  }

  const page = (
    <Page className="uat uat-run-page" labelledBy="uat-run-title" data-view="uat" data-run={feature.id}>
      <PageHeader
        id="uat-run-title"
        title={`${feature.id}: ${feature.title}`}
        description={summary(feature.uat)}
        lead={<Button onClick={onBack}>{BACK}</Button>}
        actions={
          <>
            {reopen}
            {nav && <Button onClick={() => nav.openCard(feature.id)}>{UAT_COPY.openCard}</Button>}
          </>
        }
      />
      {feature.unread && (
        <p className="meta" role="status">
          {UNREAD_COPY.why[feature.unread]} {UNREAD_COPY.next}
        </p>
      )}
      {merge && <MergeNote merge={merge} />}
      {isUatStuck(status) ? (
        <UatStuck id={feature.id} status={status} closed={unread} />
      ) : !shown ? (
        <p className="meta">{UAT_COPY.noScenarios}</p>
      ) : (
        <div className="uat-run">
          <nav className="uat-run-list" aria-label={UAT_COPY.scenarios}>
            <ol className="uat-scenarios">
              {list.map((s, i) => (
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
            <UatFailures id={feature.id} uat={feature.uat} answer={answer} closed={unread} />
            <UatCurrent
              key={`${shown.index}:${shown.scenario.title}`}
              scenario={shown.scenario}
              closed={merge !== undefined || status !== "ready"}
              // Not `closed`, which would drop what is typed: a folder can be missing for a moment.
              busy={busy || unread}
              onPass={() => void record("passed")}
              onFail={(note, stop) => record("failed", { note, stop })}
              held={held.fail}
            />
            <UatFeedback
              id={feature.id}
              uat={feature.uat}
              closed={merge !== undefined || unread}
              attaching={attaching}
              held={held.feedback}
            />
          </div>
        </div>
      )}
    </Page>
  );
  if (!shows) return page;
  // The run beside the feature's running app (STORY-96), as Work sits beside its Browser pane.
  return (
    <div ref={splitRef} className="work-split uat-split" data-preview="">
      {page}
      {pane}
    </div>
  );
}
