import { runProgress, UAT_COPY, uatLabel, type FeatureUat } from "@featra/work-format/uat";
import type { WorkList } from "@featra/work-format/work-list";
import { UNREAD_COPY } from "../../work-list.ts";
import { Button } from "../controls/Button.tsx";
import { ViewIcon } from "../icons.tsx";
import { Page, PageEmpty, PageHeader } from "../Page.tsx";
import { uatFeatures, useUatNav, type UatFeature } from "./uat-nav.tsx";
import { UatRun } from "./UatRun.tsx";
import { UatStuck } from "./UatStuck.tsx";

export interface UatViewProps {
  /** The current project's Work list, null until it loads. */
  list: WorkList | null;
  /** The current project's folder, null when there is none. */
  dir: string | null;
  /** The feature whose run is open, or null for the list. */
  run: string | null;
  onRun: (feature: string | null) => void;
}

/**
 * Where a listed feature stands: its status, and once ready how many scenarios it has, or how its run is going; a
 * follow-up run (STORY-95) says which run it is, and counts only its own scenarios.
 */
function statusLine(uat: FeatureUat): string {
  const label = uatLabel(uat);
  if (uat.merge || uat.status !== "ready") return label;
  const { passed, failed, total, run } = runProgress(uat.scenarios);
  const head = run > 1 ? `${label} · ${UAT_COPY.run(run)}` : label;
  if (passed + failed === 0) return `${head} · ${UAT_COPY.count(total)}`;
  const line = `${head} · ${UAT_COPY.progress(passed, total)}`;
  return failed > 0 ? `${line} · ${UAT_COPY.failedCount(failed)}` : line;
}

function Feature({ feature, onRun }: { feature: UatFeature; onRun: (feature: string) => void }) {
  const nav = useUatNav();
  const { status } = feature.uat;
  return (
    <li className="uat-item" data-feature={feature.id} data-status={status}>
      <div className="uat-head">
        <span className="uat-id">{feature.id}</span>
        <span className="uat-title">{feature.title}</span>
      </div>
      <p className="meta uat-status">{statusLine(feature.uat)}</p>
      {feature.unread && <p className="meta">{UNREAD_COPY.why[feature.unread]}</p>}
      <UatStuck id={feature.id} status={status} closed={feature.unread !== undefined} />
      <div className="uat-actions">
        <Button onClick={() => onRun(feature.id)}>{UAT_COPY.openRun}</Button>
        {nav && <Button onClick={() => nav.openCard(feature.id)}>{UAT_COPY.openCard}</Button>}
      </div>
    </li>
  );
}

/**
 * The UAT view (STORY-93): the current project's features waiting at UAT, each with where it stands and its run, and
 * those passed and merging (STORY-94). A feature's run runs its scenarios.
 */
export function UatView({ list, dir, run, onRun }: UatViewProps) {
  const all = uatFeatures(list);
  const open = run === null ? undefined : all.find((f) => f.id === run);
  if (open) return <UatRun feature={open} dir={dir} preview={list?.preview === true} onBack={() => onRun(null)} />;
  // A merged feature is through UAT: its run still opens, from its card, but the list is what waits.
  const features = all.filter((f) => f.uat.merge?.state !== "merged");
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
