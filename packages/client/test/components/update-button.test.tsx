import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeUpdateState, NO_UPDATE } from "../../src/bridge.ts";
import { noChats } from "../../src/chats.ts";
import { UpdateButton } from "../../src/components/UpdateButton.tsx";
import { useRestartToUpdate } from "../../src/components/useRestartToUpdate.ts";
import { renderApp, titleBar } from "../harness.tsx";

afterEach(cleanup);

const RESTART = { name: "Restart to update" };

/** The title bar's button where the host doesn't update itself: no updates bridge, and no server's chats. */
function HostlessButton() {
  return <UpdateButton restart={useRestartToUpdate(undefined, noChats(""), () => {})} />;
}

describe("Restart to update in the title bar (STORY-89)", () => {
  it("appears once main says an update has downloaded, naming the version in its tooltip", async () => {
    const { pushUpdate } = renderApp();
    expect(within(titleBar()).queryByRole("button", RESTART)).toBeNull();
    pushUpdate({ kind: "ready", version: "0.2.0" });
    const button = within(titleBar()).getByRole("button", RESTART);
    expect(button.getAttribute("data-tip")).toBe("Featra 0.2.0 is ready");
    expect(button.getAttribute("data-variant")).toBe("primary");
  });

  it("shows at once when the update was ready before the window opened", async () => {
    renderApp({ update: { kind: "ready", version: "0.2.0" } });
    expect(await within(titleBar()).findByRole("button", RESTART)).toBeTruthy();
  });

  it("installs only when clicked: Featra never restarts on its own", async () => {
    const { user, pushUpdate, calls } = renderApp();
    pushUpdate({ kind: "ready", version: "0.2.0" });
    expect(calls).not.toContain("updates.install");
    await user.click(screen.getByRole("button", RESTART));
    expect(calls.filter((c) => c === "updates.install")).toEqual(["updates.install"]);
  });

  it("is never there where the host doesn't update itself (a browser tab)", () => {
    render(<HostlessButton />);
    expect(screen.queryByRole("button", RESTART)).toBeNull();
  });

  it("reads a malformed state from main as no update", () => {
    expect(normalizeUpdateState({ kind: "ready", version: "0.2.0" })).toEqual({ kind: "ready", version: "0.2.0" });
    for (const bad of [null, "ready", { kind: "ready" }, { kind: "ready", version: "" }, { kind: "downloading" }])
      expect(normalizeUpdateState(bad)).toEqual(NO_UPDATE);
  });
});
