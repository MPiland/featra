/**
 * BUG-32: a settings save that fails. The real App, Settings pages and UAT section; only the host's storage is faked,
 * refusing every write as Windows does when the rename that saves the file still fails after the store's retries.
 * Settings says so, and the control goes back to the value that is stored.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS, SAVE_FAILED_REASONS } from "../../../src/bridge.ts";
import { serverChecks } from "../../../src/checks-bridge.ts";
import { ProjectUat } from "../../../src/components/settings/ProjectUat.tsx";
import type { ServerClient } from "../../../src/server-client.ts";
import { renderApp, type HostOptions } from "../../harness.tsx";
import { NO_CHECKS } from "../../checks-server.ts";
import { checked, isOn, main, openSettings, switchFor, WORK } from "./helpers.tsx";

afterEach(cleanup);

// The host's reason for a busy file (settings-store.ts); a server that throws says its own error.
const BUSY = SAVE_FAILED_REASONS.busy;
const EPERM = "EPERM: operation not permitted, rename 'settings.json.tmp' -> 'settings.json'";
const alerts = () =>
  within(main())
    .queryAllByRole("alert")
    .map((a) => a.textContent);

describe("BUG-32: a failed save shows an error and the control goes back to the saved value", () => {
  it("General: a switch whose save fails turns back on, and Settings says why", async () => {
    const { user, appSaved } = renderApp({ failedSaves: BUSY });
    await openSettings(user, "General");
    expect(isOn(switchFor("Notifications"))).toBe(true);
    await user.click(switchFor("Notifications"));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(alerts()).toEqual([`Couldn't save: ${BUSY}`]);
    expect(isOn(switchFor("Notifications"))).toBe(true);
    expect(appSaved()).toEqual([]);
  });

  it("Appearance: a theme that isn't saved isn't applied either", async () => {
    const { user } = renderApp({ failedSaves: BUSY });
    await openSettings(user, "Appearance");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(checked("Theme")).toBe("System");
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("App Workflow: a default whose save fails goes back to the saved choice", async () => {
    const { user } = renderApp({ failedSaves: BUSY });
    await openSettings(user, WORK, "App");
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(alerts()).toEqual([`Couldn't save: ${BUSY}`]);
    expect(checked("Feature progress")).toBe("Stories");
  });

  it("the next save that works clears the error; a page opened later doesn't show an old one", async () => {
    const host: HostOptions = { failedSaves: BUSY };
    const { user, appSaved } = renderApp(host);
    await openSettings(user, "General");
    await user.click(switchFor("Notifications"));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    delete host.failedSaves;
    await user.click(switchFor("Notifications"));
    expect(alerts()).toEqual([]);
    expect(isOn(switchFor("Notifications"))).toBe(false);
    expect(appSaved()).toEqual([{ ...DEFAULT_APP_SETTINGS, notifications: false }]);

    host.failedSaves = BUSY;
    await user.click(switchFor("Notifications"));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    await openSettings(user, "Appearance");
    expect(alerts()).toEqual([]);
  });

  it("Project Workflow: an override whose save fails isn't marked, its choice goes back, and Settings says why", async () => {
    const { user, projectFiles } = renderApp({ failedSaves: BUSY });
    await openSettings(user, WORK);
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(alerts()).toEqual([`Couldn't save: ${BUSY}`]);
    expect(checked("Feature progress")).toBe("Stories");
    expect(within(main()).queryByText(/^Overridden/)).toBeNull();
    // The rest of the page still works: a failed save is not a config file that can't be read.
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Tasks" }).disabled).toBe(false);
    expect([...projectFiles.values()]).toEqual([]);
  });

  it("UAT: a switch whose save is refused turns back off, and the section says why", async () => {
    const server = {
      call: async (method: string) => {
        if (method === "checks.load") return NO_CHECKS;
        throw new Error(EPERM);
      },
      watch: () => () => {},
      close: () => {},
    } as unknown as ServerClient;
    const user = userEvent.setup();
    render(<ProjectUat checks={serverChecks(server)} dir="/p" />);
    const uat = await screen.findByRole("switch", { name: "User acceptance testing" });
    await user.click(uat);
    expect((await screen.findByRole("alert")).textContent).toBe(`Couldn't save: ${EPERM}`);
    expect(isOn(screen.getByRole("switch", { name: "User acceptance testing" }))).toBe(false);
  });
});
