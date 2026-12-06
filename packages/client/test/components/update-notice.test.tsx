import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NO_UPDATE, normalizeUpdateCheck, normalizeUpdateState } from "../../src/bridge.ts";
import { renderApp, titleBar } from "../harness.tsx";
import { item, openPath } from "../menu-harness.ts";

afterEach(cleanup);

/**
 * STORY-92: where Featra only says a newer release is out (macOS until it is signed), the title bar and Help > Check
 * for Updates say so, with a Download link to the release's page that opens in the OS browser. Main's update service
 * is the host here (its rules are proved in apps/desktop/test/update-notice.test.ts).
 */
const PAGE = "https://github.com/MPiland/featra/releases/tag/v0.2.1";
const OUT = { kind: "available", version: "0.2.1", page: PAGE } as const;
const DOWNLOAD = { name: "Download Featra 0.2.1" };

describe("the update notice in the title bar (STORY-92)", () => {
  it("says the release is out, with a Download link that opens its page in the OS browser", async () => {
    const { user, pushUpdate, calls } = renderApp();
    expect(within(titleBar()).queryByText("Featra 0.2.1 is out")).toBeNull();
    pushUpdate(OUT);
    expect(within(titleBar()).getByText("Featra 0.2.1 is out")).toBeTruthy();
    const link = within(titleBar()).getByRole("link", DOWNLOAD);
    expect(link.textContent).toBe("Download");
    await user.click(link);
    expect(calls.filter((c) => c.startsWith("openExternal:"))).toEqual([`openExternal:${PAGE}`]);
  });

  it("offers no restart: nothing was downloaded to install", () => {
    const { pushUpdate, calls } = renderApp();
    pushUpdate(OUT);
    expect(within(titleBar()).queryByRole("button", { name: "Restart to update" })).toBeNull();
    expect(calls).not.toContain("updates.install");
  });

  it("shows at once when main found the release before the window opened", async () => {
    renderApp({ update: OUT });
    expect(await within(titleBar()).findByRole("link", DOWNLOAD)).toBeTruthy();
  });
});

describe("Help > Check for Updates where Featra only says a release is out (STORY-92)", () => {
  it("says the release is out, with the same Download link", async () => {
    const app = renderApp({ updateCheck: OUT });
    await openPath(app.user, "Help");
    await app.user.click(item("Check for Updates"));
    const dialog = screen.getByRole("dialog", { name: "Check for Updates" });
    expect(await within(dialog).findByRole("link", DOWNLOAD)).toBeTruthy();
    expect(within(dialog).getByRole("status").textContent).toBe("Featra 0.2.1 is out");
    expect(within(dialog).queryByRole("button", { name: "Restart to update" })).toBeNull();
    await app.user.click(within(dialog).getByRole("link", DOWNLOAD));
    expect(app.calls).toContain(`openExternal:${PAGE}`);
  });
});

describe("a release page from main (STORY-92)", () => {
  it("is taken only when it is one of the public repo's release pages", () => {
    expect(normalizeUpdateState(OUT)).toEqual(OUT);
    expect(normalizeUpdateCheck(OUT)).toEqual(OUT);
    for (const page of ["https://example.com/featra.dmg", "http://github.com/MPiland/featra/releases/tag/v0.2.1", 7]) {
      expect(normalizeUpdateState({ ...OUT, page }), String(page)).toEqual(NO_UPDATE);
      expect(normalizeUpdateCheck({ ...OUT, page }), String(page)).toEqual({ kind: "checkFailed" });
    }
    expect(normalizeUpdateState({ kind: "available", page: PAGE })).toEqual(NO_UPDATE);
  });
});
