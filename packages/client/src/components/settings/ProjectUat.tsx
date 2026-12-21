import { UAT_COPY } from "@featra/work-format/uat";
import type { ChecksBridge } from "../../checks-bridge.ts";
import { PRS_PAGE_COPY } from "../../checks-bridge.ts";
import { saveFailedText } from "../../settings.ts";
import { SettingRow } from "../controls/SettingRow.tsx";
import { Switch } from "../controls/Switch.tsx";
import { SettingsGroup } from "./SettingsGroup.tsx";
import { useSection } from "./use-section.ts";

const LOAD = (checks: ChecksBridge, dir: string) => checks.load(dir);

/** A save's refusal reads as one, as on the rest of Settings (BUG-32). */
const saved = async <V extends { error: string | null }>(save: Promise<V>): Promise<V> => {
  const answer = await save;
  return answer.error ? { ...answer, error: saveFailedText(answer.error) } : answer;
};

/**
 * Project settings' UAT section (STORY-93): whether a finished feature waits for the user to test it before it merges
 * to main. Off by default; saved as `uat` in the project's config.
 */
export function ProjectUat({ checks, dir }: { checks: ChecksBridge; dir: string }) {
  const { view, change } = useSection(checks, dir, LOAD);
  if (!view) return <p className="settings-intro">{PRS_PAGE_COPY.loading}</p>;

  return (
    <section className="settings-group" aria-label={UAT_COPY.view}>
      <h3>{UAT_COPY.view}</h3>
      {view.error && (
        <p role="alert" className="setting-error">
          {view.error}
        </p>
      )}
      <SettingsGroup>
        <SettingRow id="uat-on" label={UAT_COPY.setting} help={UAT_COPY.settingHint}>
          {(aria) => (
            <Switch
              checked={view.uat}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(uat) => void change(saved(checks.set(dir, { uat })))}
            />
          )}
        </SettingRow>
      </SettingsGroup>
    </section>
  );
}
