import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeUpdateCheck, type UpdateCheck } from "../../src/bridge.ts";
import { renderApp } from "../harness.tsx";
import { item, openPath } from "../menu-harness.ts";
import { openSettings } from "./settings/helpers.tsx";

afterEach(cleanup);

/**
 * STORY-90: Help > Check for Updates in the window. Main's update service is the host here (its rules are proved in
 * apps/desktop/test/updates.test.ts): the fake answers the check and pushes how it goes, as main does.
 */
async function checkForUpdates(options: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp(options);
  await openPath(app.user, "Help");
  await app.user.click(item("Check for Updates"));
  const dialog = screen.getByRole("dialog", { name: "Check for Updates" });
  const status = within(dialog).getByRole("status");
  return { ...app, dialog, status };
}

describe("Help > Check for Updates (STORY-90)", () => {
  it("checks now, and says Featra is up to date", async () => {
    const { calls, status, pushCheck } = await checkForUpdates();
    expect(calls.filter((c) => c === "updates.check")).toEqual(["updates.check"]);
    expect(status.textContent).toBe("Checking for updates…");
    pushCheck({ kind: "upToDate" });
    expect(status.textContent).toBe("Featra is up to date");
  });

  it("shows the download's progress, then offers Restart to update once it is ready", async () => {
    const { dialog, status, pushCheck, user, calls } = await checkForUpdates();
    pushCheck({ kind: "downloading", version: "0.2.1", percent: 42 });
    expect(status.textContent).toBe("Downloading Featra 0.2.1");
    const bar = within(dialog).getByRole("progressbar", { name: "Download progress" });
    expect(bar.getAttribute("aria-valuenow")).toBe("42");
    expect(within(dialog).getByText("42%")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Restart to update" })).toBeNull();

    pushCheck({ kind: "ready", version: "0.2.1" });
    expect(status.textContent).toBe("Featra 0.2.1 is ready");
    expect(within(dialog).queryByRole("progressbar")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Restart to update" }));
    expect(calls).toContain("updates.install");
  });

  it("says what went wrong in plain words", async () => {
    const { status, pushCheck } = await checkForUpdates();
    pushCheck({ kind: "checkFailed" });
    expect(status.textContent).toBe("Couldn't check for updates. Check your internet connection and try again.");
    pushCheck({ kind: "downloadFailed", version: "0.2.1" });
    expect(status.textContent).toBe("Couldn't download Featra 0.2.1. Try again later.");
  });

  it("follows a check already running, showing where it is", async () => {
    const running: UpdateCheck = { kind: "downloading", version: "0.2.1", percent: 30 };
    const { dialog, status } = await checkForUpdates({ updateCheck: running });
    expect(await within(dialog).findByText("30%")).toBeTruthy();
    expect(status.textContent).toBe("Downloading Featra 0.2.1");
  });

  it("says so where Featra doesn't update itself (a build from source)", async () => {
    const { status } = await checkForUpdates({ updateCheck: { kind: "unavailable" } });
    expect(await within(status).findByText("This copy of Featra doesn't update itself.")).toBeTruthy();
  });

  it("closes, leaving the check to main", async () => {
    const { user, calls } = await checkForUpdates();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.filter((c) => c === "updates.check")).toHaveLength(1);
  });

  it("isn't in a plain browser tab, which can't update Featra", async () => {
    const { user } = renderApp({ platform: "web" });
    await openPath(user, "Help");
    expect(screen.queryByRole("menuitem", { name: "Check for Updates" })).toBeNull();
  });

  it("reads a malformed check from main as a failed check, never as up to date", () => {
    const ok: UpdateCheck[] = [
      { kind: "checking" },
      { kind: "upToDate" },
      { kind: "downloading", version: "0.2.1", percent: 42 },
      { kind: "ready", version: "0.2.1" },
      { kind: "checkFailed" },
      { kind: "downloadFailed", version: "0.2.1" },
      { kind: "unavailable" },
    ];
    for (const check of ok) expect(normalizeUpdateCheck(check)).toEqual(check);
    expect(normalizeUpdateCheck({ kind: "downloading", version: "0.2.1", percent: 142.5 })).toEqual({
      kind: "downloading",
      version: "0.2.1",
      percent: 100,
    });
    for (const bad of [null, "upToDate", { kind: "ready" }, { kind: "downloading", version: "0.2.1" }, { kind: "x" }])
      expect(normalizeUpdateCheck(bad)).toEqual({ kind: "checkFailed" });
  });
});

const toggle = () => screen.getByRole("switch", { name: "Check for updates automatically" });

describe("Settings > General > Check for updates automatically (STORY-90)", () => {
  it("is on by default, and turning it off is saved for main to read", async () => {
    const app = renderApp();
    await openSettings(app.user, "General");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    await app.user.click(toggle());
    expect(app.appSaved().at(-1)).toMatchObject({ checkForUpdates: false });
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    await app.user.click(toggle());
    expect(app.appSaved().at(-1)).toMatchObject({ checkForUpdates: true });
  });

  it("can't be changed, and says why, where Featra doesn't update itself", async () => {
    const app = renderApp({ checksForUpdates: false });
    await openSettings(app.user, "General");
    expect(toggle().hasAttribute("disabled")).toBe(true);
    const why = screen.getByText("This copy of Featra doesn't update itself.");
    expect(toggle().getAttribute("aria-describedby")).toContain(why.id);
    await app.user.click(toggle());
    expect(app.appSaved()).toEqual([]);
  });
});
