/**
 * STORY-80 AC4, a refused save: the real Checks, Proof and Pull requests sections over the real bridge (serverChecks),
 * whose only stand-in is the server's socket. A save the server refuses answers with an empty section and why; the
 * section keeps what it showed, the field keeps the typed text and says why beside it (PR #107 review, High 1).
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { ChecksView, ProofView } from "@featra/work-format";
import { serverChecks } from "../../../src/checks-bridge.ts";
import type { ServerClient } from "../../../src/server-client.ts";
import { ProjectChecks } from "../../../src/components/settings/ProjectChecks.tsx";
import { ProjectProof } from "../../../src/components/settings/ProjectProof.tsx";
import { ProjectPrs } from "../../../src/components/settings/ProjectPrs.tsx";
import { NO_CHECKS, NO_PROOF } from "../../checks-server.ts";

afterEach(cleanup);

const DIR = "/p";
const CHECKS: ChecksView = {
  ...NO_CHECKS,
  command: "pnpm test",
  testCommand: "npx vitest run {file}",
  openStoryPrs: false,
  prRefreshMinutes: 10,
};
const PROOF: ProofView = { ...NO_PROOF, devServerCommand: "pnpm dev", devServerUrl: "http://localhost:5173" };

/** The server's socket: it loads the sections and refuses every save with `refusal`, as the server does. */
function socket(refusal: string) {
  const calls: string[] = [];
  const server = {
    call: async (method: string, params: unknown) => {
      calls.push(`${method}:${JSON.stringify(params)}`);
      if (method === "checks.load") return CHECKS;
      if (method === "proof.load") return PROOF;
      throw new Error(refusal);
    },
    watch: () => () => {},
    close: () => {},
  } as unknown as ServerClient;
  return { checks: serverChecks(server), calls };
}

const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const rowOf = (el: HTMLElement) => el.closest<HTMLElement>(".setting-row")!;

describe("AC4: a refused save keeps the section and the typed text", () => {
  it("Checks: the other fields keep their values, the typed text stays, and why shows beside the field", async () => {
    const { checks } = socket("checkCommand must be one line.");
    const user = userEvent.setup();
    render(<ProjectChecks checks={checks} dir={DIR} />);
    await user.type(await screen.findByRole("textbox", { name: "Check command" }), " --run");
    await user.tab();
    const alert = await within(rowOf(box("Check command"))).findByRole("alert");
    expect(alert.textContent).toBe("checkCommand must be one line.");
    expect(box("Check command").value).toBe("pnpm test --run");
    expect(box("Check command").getAttribute("aria-describedby")).toContain(alert.id);
    expect(box("Linked test command").value).toBe("npx vitest run {file}");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("Proof: the other fields keep their values, the typed text stays, and why shows beside the field", async () => {
    const { checks } = socket("devServerUrl must be a URL.");
    const user = userEvent.setup();
    render(<ProjectProof checks={checks} dir={DIR} />);
    await user.clear(await screen.findByRole("textbox", { name: "Dev-server URL" }));
    await user.type(box("Dev-server URL"), "nope");
    await user.tab();
    const alert = await within(rowOf(box("Dev-server URL"))).findByRole("alert");
    expect(alert.textContent).toBe("devServerUrl must be a URL.");
    expect(box("Dev-server URL").value).toBe("nope");
    expect(box("Dev-server command").value).toBe("pnpm dev");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("Pull requests: the minutes keep the typed number, and why shows beside them", async () => {
    const { checks } = socket("Lost the connection to Featra's local server. Try again.");
    const user = userEvent.setup();
    render(<ProjectPrs checks={checks} dir={DIR} />);
    const minutes = await screen.findByRole<HTMLInputElement>("spinbutton", { name: "Refresh open PRs every" });
    await user.clear(minutes);
    await user.type(minutes, "5");
    await user.tab();
    const alert = await within(rowOf(minutes)).findByRole("alert");
    expect(alert.textContent).toBe("Lost the connection to Featra's local server. Try again.");
    expect(minutes.value).toBe("5");
    expect(screen.getByRole("switch", { name: "Open story PRs automatically" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("a section's own error stays when a field then saves: only that field's note changes", async () => {
    const { checks, calls } = socket("unused");
    // The where choice is refused; the field's save answers with the section as it is after.
    let refuseWhere = true;
    const saving = {
      ...checks,
      set: async (_dir: string, patch: Parameters<typeof checks.set>[1]) =>
        "where" in patch && refuseWhere
          ? { ...NO_CHECKS, error: "Where checks run couldn't be saved." }
          : { ...CHECKS, ...patch, where: patch.where ?? CHECKS.where, error: null },
    };
    const user = userEvent.setup();
    render(<ProjectChecks checks={saving} dir={DIR} />);
    await user.click(await screen.findByRole("radio", { name: "CI" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Where checks run couldn't be saved.");
    // The refused choice didn't blank the section either.
    expect(box("Check command").value).toBe("pnpm test");
    refuseWhere = false;
    await user.type(box("Check command"), " --run");
    await user.tab();
    await waitFor(() => expect(within(rowOf(box("Check command"))).getByRole("status").textContent).toBe("Saved"));
    expect(screen.getByRole("alert").textContent).toBe("Where checks run couldn't be saved.");
    expect(calls).toEqual(['checks.load:{"dir":"/p"}']);
  });
});
