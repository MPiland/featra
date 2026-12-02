import { useState, type ReactNode } from "react";
import { ASK_MODE, modeLabel, modeWhere } from "@featra/work-format/modes";
import { EFFORTS, sourceTag, type Effort, type Role } from "@featra/work-format/roles";
import { EFFORT_OPTIONS, modelOptions, ROLES_COPY } from "../../roles-page.ts";
import type { RoleEdit, RoleEditResult } from "../../roles-bridge.ts";
import { Dropdown } from "../controls/Dropdown.tsx";
import { AutoSaveText } from "../controls/AutoSaveText.tsx";
import { Button } from "../controls/Button.tsx";
import type { RowAria } from "../controls/SettingRow.tsx";

export interface RoleEditorProps {
  role: Role;
  /** Makes one change to the project's roles; the list then arrives from the watch. */
  onEdit: (edit: RoleEdit) => Promise<RoleEditResult>;
}

const asEffort = (value: string): Effort => EFFORTS.find((e) => e === value) ?? "medium";

/** A role's field: its label over it, as Settings' fields read in the narrow editor. */
function RoleField({ id, label, children }: { id: string; label: string; children: (aria: RowAria) => ReactNode }) {
  return (
    <div className="role-field">
      <span id={`${id}-label`} className="setting-label">
        {label}
      </span>
      {children({ labelledBy: `${id}-label`, describedBy: undefined })}
    </div>
  );
}

/**
 * One role: its prompt, model and effort for a built-in or custom role (saved as the project's file), read-only for a
 * provider's agent, which Customize copies into the project. The mode is the provider's own setting, shown, not set.
 * Its name and prompt save themselves as every Settings field does (STORY-80): AutoSaveText, one implementation.
 */
export function RoleEditor({ role, onEdit }: RoleEditorProps) {
  const { source } = role;
  const provider = source.kind === "provider";
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (edit: RoleEdit) => {
    const result = await onEdit(edit);
    setError(result.ok ? null : result.error);
    return result;
  };
  /** A field's save: why it was refused shows beside the field (STORY-80); the list then arrives from the watch. */
  const saveField = async (edit: RoleEdit) => {
    const result = await onEdit(edit);
    return result.ok ? null : result.error;
  };
  const save = (patch: Partial<Pick<Role, "prompt" | "model" | "effort">>) =>
    run({ action: "save", id: role.id, ...patch });
  const mode = role.mode ?? ASK_MODE;
  // A role's id can hold a provider and scope ("claude:project:reviewer"): its fields' ids keep letters and digits.
  const key = `role-${role.id.replaceAll(/[^\w-]/g, "-")}`;
  const act = (action: "reset" | "duplicate" | "customize" | "delete") => run({ action, id: role.id });

  return (
    <section className="role-editor" aria-label={role.name}>
      <div className="role-editor-head">
        <h3>{role.name}</h3>
        <span className="role-tag">{sourceTag(source)}</span>
      </div>
      {role.description && <p className="settings-intro">{role.description}</p>}
      {role.note && <p className="chat-note">{role.note}</p>}
      <div className="role-fields">
        {source.kind === "custom" && (
          <RoleField id={`${key}-name`} label={ROLES_COPY.name}>
            {(aria) => (
              <AutoSaveText
                id={`${key}-name-input`}
                value={role.name}
                aria={aria}
                onSave={(name) => saveField({ action: "rename", id: role.id, name: name ?? "" })}
              />
            )}
          </RoleField>
        )}
        <RoleField id={`${key}-prompt`} label={ROLES_COPY.prompt}>
          {(aria) =>
            provider ? (
              <p className="role-prompt" aria-labelledby={aria.labelledBy}>
                {role.prompt || <span className="meta">{ROLES_COPY.noPrompt}</span>}
              </p>
            ) : (
              <AutoSaveText
                id={`${key}-prompt-input`}
                value={role.prompt}
                aria={aria}
                multiline
                onSave={(prompt) => saveField({ action: "save", id: role.id, prompt: prompt ?? "" })}
              />
            )
          }
        </RoleField>
        {provider ? (
          <p className="role-readout">
            {ROLES_COPY.model}: {role.model} · {ROLES_COPY.effort}: {role.effort}
          </p>
        ) : (
          <div className="role-choices">
            <Dropdown
              name={ROLES_COPY.model}
              value={role.model}
              options={modelOptions(role.model)}
              onChange={(model) => void save({ model })}
            />
            <Dropdown
              name={ROLES_COPY.effort}
              value={role.effort}
              options={EFFORT_OPTIONS}
              onChange={(effort) => void save({ effort: asEffort(effort) })}
            />
          </div>
        )}
        <p className="role-readout" title={modeWhere(mode) ?? undefined}>
          {ROLES_COPY.mode}: <span className={mode.fullAccess ? "role-full" : undefined}>{modeLabel(mode)}</span>
        </p>
      </div>
      {error && (
        <p role="alert" className="setting-error">
          {error}
        </p>
      )}
      {provider && <p className="settings-intro">{ROLES_COPY.providerHelp}</p>}
      <div className="role-actions" data-actions="role">
        {provider && (
          <Button variant="primary" onClick={() => void act("customize")}>
            {ROLES_COPY.customize}
          </Button>
        )}
        {source.kind === "built-in" && source.edited && (
          <Button onClick={() => void act("reset")}>{ROLES_COPY.reset}</Button>
        )}
        {!provider && <Button onClick={() => void act("duplicate")}>{ROLES_COPY.duplicate}</Button>}
        {source.kind === "custom" &&
          (confirming ? (
            <span role="group" aria-label={ROLES_COPY.confirmDelete} className="role-confirm">
              <Button
                variant="danger"
                onClick={() => {
                  setConfirming(false);
                  void act("delete");
                }}
              >
                {ROLES_COPY.delete}
              </Button>
              <Button onClick={() => setConfirming(false)}>{ROLES_COPY.cancel}</Button>
            </span>
          ) : (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              {ROLES_COPY.delete}
            </Button>
          ))}
      </div>
    </section>
  );
}
