/**
 * BUG-32 review: saves that answer late, out of order, or not at all. The real App and Settings pages; only the host
 * is faked, holding each save until the test lets it answer, or throwing as a failed IPC call does.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS, SAVE_FAILED_REASONS } from "../../../src/bridge.ts";
import { PROJECT, renderApp, type HostOptions } from "../../harness.tsx";
import { checked, isOn, main, openSettings, picker, projectLoaded, switchFor, WORK } from "./helpers.tsx";

afterEach(cleanup);

const BUSY = SAVE_FAILED_REASONS.busy;
const WEBSITE = { dir: "/home/me/website", name: "website" };
const alerts = () =>
  within(main())
    .queryAllByRole("alert")
    .map((a) => a.textContent);

describe("BUG-32: saves that answer late or throw", () => {
  it("App settings: an earlier save that fails after a later one stored them says nothing (saves are cumulative)", async () => {
    const host: HostOptions = { slowAppSaves: true };
    const { user, answerAppSave, appSaved } = renderApp(host);
    await openSettings(user, "General");
    await user.click(switchFor("Notifications"));
    await user.click(switchFor("Notifications"));
    await answerAppSave(1);
    host.failedSaves = BUSY;
    await answerAppSave(0);
    expect(alerts()).toEqual([]);
    expect(isOn(switchFor("Notifications"))).toBe(true);
    expect(appSaved()).toEqual([DEFAULT_APP_SETTINGS]);
  });

  it("App settings: a save from one page that fails after another page's change doesn't put the old value back", async () => {
    const host: HostOptions = { slowAppSaves: true, failedSaves: BUSY };
    const { user, answerAppSave, appSaved } = renderApp(host);
    await openSettings(user, "General");
    await user.click(switchFor("Notifications"));
    await openSettings(user, "Appearance");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    await answerAppSave(0);
    expect(checked("Theme")).toBe("Dark");
    expect(alerts()).toEqual([]);
    delete host.failedSaves;
    await answerAppSave(1);
    expect(checked("Theme")).toBe("Dark");
    expect(alerts()).toEqual([]);
    expect(appSaved()).toEqual([{ ...DEFAULT_APP_SETTINGS, notifications: false, theme: "dark" }]);
  });

  it("Project: a save that answers after switching projects changes nothing on the new project", async () => {
    const { user, releaseWrites, projectFiles } = renderApp({
      projects: [PROJECT, WEBSITE],
      slowProjectWrites: true,
      failedSaves: BUSY,
    });
    await openSettings(user, WORK);
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    await user.click(picker());
    await user.click(screen.getByRole("option", { name: WEBSITE.name }));
    await projectLoaded();
    await releaseWrites();
    expect(picker().textContent).toBe(`Project: ${WEBSITE.name}`);
    expect(main().querySelector('[aria-busy="true"]')).toBeNull();
    expect(alerts()).toEqual([]);
    expect(checked("Feature progress")).toBe("Stories");
    expect([...projectFiles.values()]).toEqual([]);
  });

  it("Project: a key whose save fails after another key's save stored still says so (each saves one key)", async () => {
    const host: HostOptions = { slowProjectWrites: true };
    const { user, answerProjectWrite, projectFiles } = renderApp(host);
    await openSettings(user, WORK);
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    await user.click(switchFor("Require acceptance before Done"));
    await answerProjectWrite(1);
    expect(projectFiles.get(PROJECT.dir)).toEqual({ requireAccept: false });
    host.failedSaves = BUSY;
    await answerProjectWrite(0);
    expect(alerts()).toEqual([`Couldn't save: ${BUSY}`]);
    expect(checked("Feature progress")).toBe("Stories");
    expect(isOn(switchFor("Require acceptance before Done"))).toBe(false);
  });

  it("App settings: a save that throws says so, and the control goes back to the stored value", async () => {
    const { user } = renderApp({ throwingSaves: true });
    await openSettings(user, "General");
    await user.click(switchFor("Notifications"));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(alerts()).toEqual([`Couldn't save: ${SAVE_FAILED_REASONS.unknown}`]);
    expect(isOn(switchFor("Notifications"))).toBe(true);
  });

  it("Project: a save that throws says so, and the choice goes back to the stored one", async () => {
    const { user } = renderApp({ throwingSaves: true });
    await openSettings(user, WORK);
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    expect(await within(main()).findByRole("alert")).toBeTruthy();
    expect(alerts()).toEqual([`Couldn't save: ${SAVE_FAILED_REASONS.unknown}`]);
    expect(checked("Feature progress")).toBe("Stories");
    expect(within(main()).queryByText(/^Overridden/)).toBeNull();
  });
});
