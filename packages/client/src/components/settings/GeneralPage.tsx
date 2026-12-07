import type { AppSettings, CloseButton, CloseToTraySupport } from "../../settings.ts";
import { closeButtonOptions, inboxWaitOptions } from "../../settings-pages.ts";
import { CHECK_COPY } from "../../updates.ts";
import { Dropdown } from "../controls/Dropdown.tsx";
import { SegmentedControl } from "../controls/SegmentedControl.tsx";
import { SettingRow } from "../controls/SettingRow.tsx";
import { Switch } from "../controls/Switch.tsx";
import { SettingsGroup } from "./SettingsGroup.tsx";

export interface GeneralPageProps {
  app: AppSettings;
  support: NonNullable<CloseToTraySupport>;
  /** Whether this Featra checks for updates; where it doesn't, its automatic checks setting does nothing. */
  checksForUpdates: boolean;
  onChange: (patch: Partial<AppSettings>) => void;
}

/**
 * General: what the window's close button does, when an agent's request reaches the Inbox and the desktop, and whether
 * Featra checks for updates on its own.
 */
export function GeneralPage({ app, support, checksForUpdates, onChange }: GeneralPageProps) {
  const id = "app-closeButton";
  return (
    <>
      <SettingsGroup>
        <SettingRow id={id} label="Close button" status={support.available ? undefined : support.reason}>
          {(aria) => (
            <SegmentedControl
              name={id}
              // Without a tray, close always quits: show what really happens rather than a choice that does nothing.
              value={support.available ? app.closeButton : "quit"}
              options={closeButtonOptions(support)}
              onChange={(closeButton: CloseButton) => onChange({ closeButton })}
              disabled={!support.available}
              {...aria}
            />
          )}
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title="Inbox and notifications">
        <SettingRow
          id="app-inboxWait"
          label="Inbox wait"
          help="How long a request waits in its chat before it is also in the Inbox."
        >
          {() => (
            <Dropdown
              name="Inbox wait"
              value={String(app.inboxWaitMinutes)}
              options={inboxWaitOptions(app.inboxWaitMinutes)}
              onChange={(v) => onChange({ inboxWaitMinutes: Number(v) })}
            />
          )}
        </SettingRow>
        <SettingRow
          id="app-notifications"
          label="Notifications"
          help="When Featra isn't focused, tell me as soon as an agent needs me."
        >
          {(aria) => (
            <Switch
              id="app-notifications"
              checked={app.notifications}
              onChange={(notifications) => onChange({ notifications })}
              {...aria}
            />
          )}
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title="Updates">
        <SettingRow
          id="app-checkForUpdates"
          label={CHECK_COPY.setting}
          help={CHECK_COPY.settingHelp}
          status={checksForUpdates ? undefined : CHECK_COPY.unavailable}
        >
          {(aria) => (
            <Switch
              id="app-checkForUpdates"
              checked={app.checkForUpdates}
              onChange={(checkForUpdates) => onChange({ checkForUpdates })}
              disabled={!checksForUpdates}
              {...aria}
            />
          )}
        </SettingRow>
      </SettingsGroup>
    </>
  );
}
