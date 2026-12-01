import type { ChecksBridge, ChecksPatch } from "../../checks-bridge.ts";
import { CHECKS_PAGE_COPY as COPY } from "../../checks-bridge.ts";
import { SegmentedControl } from "../controls/SegmentedControl.tsx";
import { AutoSaveText } from "../controls/AutoSaveText.tsx";
import { SettingRow } from "../controls/SettingRow.tsx";
import { SettingsGroup } from "./SettingsGroup.tsx";
import { useSection } from "./use-section.ts";
import { Button } from "../controls/Button.tsx";

const WHERE = [
  { value: "ci", label: COPY.ci },
  { value: "local", label: COPY.local },
] as const;

const LOAD = (checks: ChecksBridge, dir: string) => checks.load(dir);

type Field = "command" | "testCommand" | "testReportArtifact" | "testReportFiles";

/**
 * Project settings' Checks section (STORY-56): where checks run, the check command and the linked test command, and
 * the test report CI uploads (STORY-57). Each field saves itself when it is left (STORY-80). A command someone
 * proposed is only filled in by "Use this"; nothing is applied until the user leaves the field.
 */
export function ProjectChecks({ checks, dir }: { checks: ChecksBridge; dir: string }) {
  const { view, change: changed, saveField: saved } = useSection(checks, dir, LOAD);
  if (!view) return <p className="settings-intro">{COPY.loading}</p>;

  const change = (patch: ChecksPatch) => changed(checks.set(dir, patch));
  /** A field's save: why it was refused shows beside the field, not over the section. */
  const saveField = (patch: ChecksPatch) => saved(checks.set(dir, patch));
  const unconfirmed = (f: Field) => view.unconfirmed.some((u) => u === f);
  const field = (f: Field, label: string, help: string) => (
    <SettingRow id={`checks-${f}`} label={label} help={help}>
      {(aria) => (
        <>
          <AutoSaveText
            id={`checks-${f}-input`}
            value={view[f] ?? ""}
            aria={aria}
            onSave={(text) => saveField({ [f]: text })}
          >
            {(fill) =>
              view.proposals
                .filter((p) => p.field === f)
                .map((p) => (
                  <div key={`${p.source}:${p.value}`} className="setting-help">
                    <span>{COPY.proposed(p.source)}: </span>
                    <code>{p.value}</code>{" "}
                    <Button variant="ghost" size="sm" onClick={() => fill(p.value)}>
                      {COPY.use}
                    </Button>
                  </div>
                ))
            }
          </AutoSaveText>
          {unconfirmed(f) && (
            <div className="setting-help">
              <span>{COPY.changed}: </span>
              <code>{view[f]}</code>{" "}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void change({ confirm: view.unconfirmed.filter((u) => u === f) })}
              >
                {COPY.confirm}
              </Button>
            </div>
          )}
        </>
      )}
    </SettingRow>
  );

  return (
    <section className="settings-group" aria-label={COPY.title}>
      <h3>{COPY.title}</h3>
      <p className="settings-intro">{COPY.intro}</p>
      {view.error && (
        <p role="alert" className="setting-error">
          {view.error}
        </p>
      )}
      <SettingsGroup>
        <SettingRow id="checks-where" label={COPY.where} status={view.chosen ? undefined : view.reason}>
          {(aria) => (
            <SegmentedControl
              name="checks-where"
              value={view.where}
              options={WHERE}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(where) => void change({ where })}
            />
          )}
        </SettingRow>
        {field("command", COPY.command, COPY.commandHint)}
        {field("testCommand", COPY.testCommand, COPY.testHint)}
        {field("testReportArtifact", COPY.reportArtifact, COPY.reportArtifactHint)}
        {field("testReportFiles", COPY.reportFiles, COPY.reportFilesHint)}
      </SettingsGroup>
    </section>
  );
}
