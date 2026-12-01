import { useEffect, useState } from "react";
import { DESIGN_REVIEW_COPY } from "@featra/work-format";
import type { ProofMode } from "@featra/work-format/proof";
import type { ChecksBridge } from "../../checks-bridge.ts";
import { PROOF_PAGE_COPY as COPY, type ProofPatch, type ProofView } from "../../proof-bridge.ts";
import { SegmentedControl } from "../controls/SegmentedControl.tsx";
import { AutoSaveText } from "../controls/AutoSaveText.tsx";
import { SettingRow } from "../controls/SettingRow.tsx";
import { Switch } from "../controls/Switch.tsx";
import { SettingsGroup } from "./SettingsGroup.tsx";
import { Button } from "../controls/Button.tsx";

type Field = "devServerCommand" | "devServerInstall" | "devServerUrl" | "testScreenshots";

/**
 * Project settings' Proof section (STORY-25): the project's proof (the answer to the question asked when its first
 * feature was shaped), the dev server Featra starts for screenshots and Preview, and where the project's tests write
 * screenshots. A dev-server or install command (the install a feature's Browser pane checkout runs, STORY-74) changed
 * through git runs only once the user confirms it here. Next to the proof, whether the Dev Lead reviews a story's
 * screenshots before it moves to Acceptance (STORY-73): on by default when the proof captures them. Each field saves
 * itself when it is left (STORY-80).
 */
export function ProjectProof({ checks, dir }: { checks: ChecksBridge; dir: string }) {
  const [loaded, setLoaded] = useState<{ dir: string; view: ProofView } | null>(null);
  const view = loaded && loaded.dir === dir ? loaded.view : null;

  useEffect(() => {
    let live = true;
    void checks.loadProof(dir).then((next) => {
      if (live) setLoaded({ dir, view: next });
    });
    return () => {
      live = false;
    };
  }, [checks, dir]);

  if (!view) return <p className="settings-intro">{COPY.loading}</p>;

  const change = async (patch: ProofPatch) => setLoaded({ dir, view: await checks.setProof(dir, patch) });
  /** A field's save: why it was refused shows beside the field, not over the section. */
  const saveField = async (patch: ProofPatch) => {
    const next = await checks.setProof(dir, patch);
    setLoaded({ dir, view: { ...next, error: null } });
    return next.error;
  };
  const field = (f: Field, label: string, help: string) => (
    <SettingRow id={`proof-${f}`} label={label} help={help}>
      {(aria) => (
        <>
          <AutoSaveText
            id={`proof-${f}-input`}
            value={view[f] ?? ""}
            aria={aria}
            onSave={(text) => saveField({ [f]: text })}
          />
          {((f === "devServerCommand" && view.unconfirmed) ||
            (f === "devServerInstall" && view.installUnconfirmed)) && (
            <div className="setting-help">
              <span>{COPY.changed}: </span>
              <code>{view[f]}</code>{" "}
              <Button variant="ghost" size="sm" onClick={() => void change({ confirm: true })}>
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
        <SettingRow
          id="proof-mode"
          label={COPY.proof}
          help={COPY.proofHint}
          status={view.proof ? undefined : COPY.notChosen}
        >
          {(aria) => (
            <SegmentedControl<ProofMode | "">
              name="proof-mode"
              value={view.proof ?? ""}
              options={COPY.modes}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(proof) => {
                // The choice shows at once; the saved view replaces it (or puts it back, with why).
                setLoaded({ dir, view: { ...view, proof: proof || null } });
                void change({ proof: proof || null });
              }}
            />
          )}
        </SettingRow>
        <SettingRow id="proof-design-review" label={DESIGN_REVIEW_COPY.setting} help={DESIGN_REVIEW_COPY.settingHint}>
          {(aria) => (
            <Switch
              checked={view.designReview}
              labelledBy={aria.labelledBy}
              describedBy={aria.describedBy}
              onChange={(designReview) => {
                setLoaded({ dir, view: { ...view, designReview } });
                void change({ designReview });
              }}
            />
          )}
        </SettingRow>
        {field("devServerCommand", COPY.command, COPY.commandHint)}
        {field("devServerInstall", COPY.install, COPY.installHint)}
        {field("devServerUrl", COPY.url, COPY.urlHint)}
        {field("testScreenshots", COPY.shots, COPY.shotsHint)}
      </SettingsGroup>
    </section>
  );
}
