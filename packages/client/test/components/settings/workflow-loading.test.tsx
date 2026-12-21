/**
 * BUG-29: the Project Workflow page's Checks, Pull requests and UAT sections. The real App, page, sections and checks
 * bridge (serverChecks); only the server's socket is faked, answering `checks.load` when the test says.
 */
import { cleanup, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GITHUB_COPY, type ChecksView } from "@featra/work-format";
import type { ServerClient } from "../../../src/server-client.ts";
import { NO_CHECKS, NO_PROOF } from "../../checks-server.ts";
import { PROJECT, renderApp } from "../../harness.tsx";
import { main, openSettings, WORK } from "./helpers.tsx";

afterEach(cleanup);

const LOADED: ChecksView = { ...NO_CHECKS, command: "pnpm test", github: { usable: true, missing: null } };
const SECTIONS = ["Checks", "Pull requests", "UAT"];

/**
 * The server's socket: each `checks.load` is noted and answered by `answer`; each `checks.set` is noted and answered
 * with the same view; the Proof section loads at once.
 */
function socket(answer: () => Promise<ChecksView>) {
  const loads: unknown[] = [];
  const saves: unknown[] = [];
  const server = {
    call: async (method: string, params: unknown) => {
      if (method === "proof.load") return NO_PROOF;
      if (method === "checks.set") {
        saves.push(params);
        return answer();
      }
      if (method !== "checks.load") throw new Error(`Not faked: ${method}`);
      loads.push(params);
      return answer();
    },
    watch: () => () => {},
    close: () => {},
  } as unknown as ServerClient;
  return { server, loads, saves };
}

async function openWorkflow(answer: () => Promise<ChecksView>) {
  const { server, loads, saves } = socket(answer);
  const app = renderApp({ checksServer: server });
  await openSettings(app.user, WORK);
  return { ...app, loads, saves };
}

const section = (name: string) => within(main()).findByRole("region", { name });
const loadingLines = () => within(main()).queryAllByText("Loading…");

describe("AC1: no Loading once the page's settings are loaded", () => {
  it("asks the server once for the sections that show the checks, and none stays on Loading once it answers", async () => {
    let answer!: (view: ChecksView) => void;
    const answered = new Promise<ChecksView>((resolve) => (answer = resolve));
    const { loads } = await openWorkflow(() => answered);
    expect(loads).toEqual([{ dir: PROJECT.dir }]);
    answer(LOADED);
    for (const name of SECTIONS) expect(await section(name)).toBeTruthy();
    expect(
      within(await section("Checks")).getByRole<HTMLInputElement>("textbox", { name: "Check command" }).value,
    ).toBe("pnpm test");
    expect(loadingLines()).toEqual([]);
    expect(loads).toEqual([{ dir: PROJECT.dir }]);
  });
});

describe("AC2: a part that fails to load says so", () => {
  it("a load that fails shows why in each section, not Loading", async () => {
    const why = "The server stopped.";
    await openWorkflow(() => Promise.reject(new Error(why)));
    for (const name of SECTIONS) expect(within(await section(name)).getByRole("alert").textContent).toBe(why);
    expect(loadingLines()).toEqual([]);
  });

  it("GitHub that couldn't be checked in time says so where it is used; the rest of the section loads", async () => {
    const unchecked = { usable: false, missing: GITHUB_COPY.unchecked };
    // As the server answers when nothing is chosen and GitHub couldn't be checked: no default where.
    const { user, saves } = await openWorkflow(async () => ({
      ...LOADED,
      where: null,
      chosen: false,
      reason: GITHUB_COPY.unchecked,
      github: unchecked,
    }));
    expect(within(await section("Checks")).getByText(GITHUB_COPY.unchecked)).toBeTruthy();
    // Neither place is shown as chosen, so either can be picked.
    const where = within(await section("Checks")).getAllByRole<HTMLInputElement>("radio");
    expect(where.map((radio) => radio.checked)).toEqual([false, false]);
    await user.click(where[1]!);
    expect(saves).toEqual([{ dir: PROJECT.dir, patch: { where: "local" } }]);
    expect(within(await section("Pull requests")).getByText(GITHUB_COPY.unchecked)).toBeTruthy();
    expect(
      within(await section("Pull requests")).getByRole("switch", { name: "Open story PRs automatically" }),
    ).toBeTruthy();
    expect(loadingLines()).toEqual([]);
  });
});
