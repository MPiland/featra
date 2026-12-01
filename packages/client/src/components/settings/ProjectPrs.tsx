import { isRefreshMinutes } from "@featra/work-format/checks";
import type { ChecksBridge, ChecksPatch } from "../../checks-bridge.ts";
import { PRS_PAGE_COPY as COPY } from "../../checks-bridge.ts";
import { AutoSaveText } from "../controls/AutoSaveText.tsx";
import { SettingRow } from "../controls/SettingRow.tsx";
import { Switch } from "../controls/Switch.tsx";
import { SettingsGroup } from "./SettingsGroup.tsx";
import { useSection } from "./use-section.ts";

const LOAD = (checks: ChecksBridge, dir: string) => checks.load(dir);

/**
 * Project settings' Pull requests section (STORY-11): whether a story's PR opens when it moves to review and a
 * feature's when it is accepted (STORY-14), how often open PRs are read again, and, in local mode, the one line on
 * what GitHub is missing.
 */
export function ProjectPrs({ checks, dir }: { checks: ChecksBridge; dir: string }) {
  const { view, change: changed, saveField } = useSection(checks, dir, LOAD);
  if (!view) return <p className="settings-intro">{COPY.loading}</p>;

  const change = (patch: ChecksPatch) => changed(checks.set(dir, patch));
  const saveMinutes = (text: string | null) => saveField(checks.set(dir, { prRefreshMinutes: Number(text) }));

  return (
    <section className="settings-group" aria-label={COPY.title}>
      <h3>{COPY.title}</h3>
      {view.github.missing && <p className="settings-intro">{view.github.missing}</p>}
      {view.error && (
        <p role="alert" className="setting-error">
          {view.error}
        </p>
      )}
      <SettingsGroup>
        <SettingRow id="prs-open" label={COPY.open} help={COPY.openHint}>
          {(aria) => (
            <Switch
              checked={view.openStoryPrs}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(openStoryPrs) => void change({ openStoryPrs })}
            />
          )}
        </SettingRow>
        <SettingRow id="prs-open-feature" label={COPY.openFeature} help={COPY.openFeatureHint}>
          {(aria) => (
            <Switch
              checked={view.openFeaturePrs}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(openFeaturePrs) => void change({ openFeaturePrs })}
            />
          )}
        </SettingRow>
        <SettingRow id="prs-minutes" label={COPY.minutes} help={COPY.minutesHint}>
          {(aria) => (
            <AutoSaveText
              id="prs-minutes-input"
              type="number"
              className="number-field"
              min={1}
              max={60}
              value={String(view.prRefreshMinutes)}
              aria={aria}
              invalid={(text) => (text !== "" && isRefreshMinutes(Number(text)) ? null : COPY.minutesInvalid)}
              onSave={saveMinutes}
            />
          )}
        </SettingRow>
      </SettingsGroup>
    </section>
  );
}
