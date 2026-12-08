import { UAT_COPY } from "@featra/work-format/uat";
import type { WorkList } from "@featra/work-format/work-list";
import { Button } from "../controls/Button.tsx";
import { ViewIcon } from "../icons.tsx";
import { Page, PageEmpty, PageHeader } from "../Page.tsx";
import { uatFeatures, useUatNav, type UatFeature } from "./uat-nav.tsx";
import { UatRun } from "./UatRun.tsx";
import { UatStuck } from "./UatStuck.tsx";

export interface UatViewProps {
  /** The current project's Work list, null until it loads. */
  list: WorkList | null;
  /** The feature whose run is open, or null for the list. */
  run: string | null;
  onRun: (feature: string | null) => void;
}

function Feature({ feature, onRun }: { feature: UatFeature; onRun: (feature: string) => void }) {
  const nav = useUatNav();
  const { status, scenarios } = feature.uat;
  return (
    <li className="uat-item" data-feature={feature.id} data-status={status}>
      <div className="uat-head">
        <span className="uat-id">{feature.id}</span>
        <span className="uat-title">{feature.title}</span>
      </div>
      <p className="meta uat-status">
        {UAT_COPY.status[status]}
        {status === "ready" && ` · ${UAT_COPY.count(scenarios.length)}`}
      </p>
      <UatStuck id={feature.id} status={status} />
      <div className="uat-actions">
        <Button onClick={() => onRun(feature.id)}>{UAT_COPY.openRun}</Button>
        {nav && <Button onClick={() => nav.openCard(feature.id)}>{UAT_COPY.openCard}</Button>}
      </div>
    </li>
  );
}

/**
 * The UAT view (STORY-93): the current project's features waiting at UAT, each with where it stands and its run. A
 * feature's run lists its scenarios; STORY-94 runs them.
 */
export function UatView({ list, run, onRun }: UatViewProps) {
  const features = uatFeatures(list);
  const open = run === null ? undefined : features.find((f) => f.id === run);
  if (open) return <UatRun feature={open} onBack={() => onRun(null)} />;
  return (
    <Page className="uat" labelledBy="uat-title" data-view="uat">
      <PageHeader id="uat-title" title={UAT_COPY.view} />
      {features.length === 0 ? (
        <PageEmpty icon={<ViewIcon view="uat" size={24} />} title={UAT_COPY.empty} />
      ) : (
        <ul className="uat-list" aria-label={UAT_COPY.view}>
          {features.map((f) => (
            <Feature key={f.id} feature={f} onRun={onRun} />
          ))}
        </ul>
      )}
    </Page>
  );
}
