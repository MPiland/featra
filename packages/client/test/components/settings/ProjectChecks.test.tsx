/** STORY-56 (the user's side): Project settings' Checks section chooses where checks run and confirms the commands. */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CHECKS_COPY, GITHUB_COPY, shownChecksWhere, type ChecksView } from "@featra/work-format";
import { PROJECT, renderApp } from "../../harness.tsx";
import { main, openSettings, WORK } from "./helpers.tsx";
import { quiet } from "../action-groups.ts";

afterEach(cleanup);

const VIEW: ChecksView = {
  where: "local",
  chosen: false,
  reason: CHECKS_COPY.notPublic,
  command: null,
  testCommand: null,
  proposals: [
    { field: "command", value: "pnpm test", source: "package.json" },
    { field: "testCommand", value: "npx vitest run {file} -t {namePattern}", source: "dev-lead" },
  ],
  unconfirmed: [],
  github: { usable: false, missing: GITHUB_COPY.noRemote },
  openStoryPrs: true,
  openFeaturePrs: true,
  uat: false,
  prRefreshMinutes: 2,
  testReportArtifact: null,
  testReportFiles: null,
  error: null,
};

async function open(view: ChecksView = VIEW) {
  const app = renderApp({ checks: { [PROJECT.dir]: view } });
  await openSettings(app.user, WORK);
  const section = await within(main()).findByRole("region", { name: "Checks" });
  return { ...app, section };
}
const input = (section: HTMLElement, name: string) => within(section).getByRole<HTMLInputElement>("textbox", { name });

describe("AC1: where checks run", () => {
  it("shows the default and why, and saves the user's choice", async () => {
    const { section, user, calls } = await open();
    expect(within(section).getByText(CHECKS_COPY.notPublic)).toBeTruthy();
    expect(within(section).getByRole<HTMLInputElement>("radio", { name: "This computer" }).checked).toBe(true);
    await user.click(within(section).getByRole("radio", { name: "CI" }));
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"where":"ci"}`));
    expect(within(section).getByRole<HTMLInputElement>("radio", { name: "CI" }).checked).toBe(true);
    expect(within(section).queryByText(CHECKS_COPY.notPublic)).toBeNull();
  });
});

describe("BUG-92: GitHub hasn't said whether the repo is public", () => {
  it("shows neither place as chosen, asks for a choice, and saves this computer when picked", async () => {
    const unknown = shownChecksWhere({ remote: true, workflows: true, public: null });
    const { section, user, calls } = await open({ ...VIEW, ...unknown });
    const radio = (name: string) => within(section).getByRole<HTMLInputElement>("radio", { name });
    expect(radio("This computer").checked).toBe(false);
    expect(radio("CI").checked).toBe(false);
    expect(within(section).getByText("Couldn't tell if it's public on GitHub. Choose where checks run.")).toBeTruthy();
    await user.click(radio("This computer"));
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"where":"local"}`));
    expect(radio("This computer").checked).toBe(true);
  });
});

describe("AC2: the user confirms or edits the proposed command", () => {
  it("shows each proposal and its source, fills the field on Use this, and applies nothing until the field is left", async () => {
    const { section, user, calls } = await open();
    expect(within(section).getByText("Found in package.json:")).toBeTruthy();
    expect(within(section).getByText("Proposed by the Dev Lead:")).toBeTruthy();
    // STORY-80: the field saves itself; Settings has no Save button.
    expect(within(section).queryByRole("button", { name: "Save" })).toBeNull();
    // STORY-78: an action in the text, not a way somewhere, so a small ghost Button.
    expect(quiet(within(section).getAllByRole("button", { name: "Use this" })[0])).toEqual(["ghost", "sm"]);
    await user.click(within(section).getAllByRole("button", { name: "Use this" })[0] as HTMLElement);
    expect(input(section, "Check command").value).toBe("pnpm test");
    expect(document.activeElement).toBe(input(section, "Check command"));
    expect(calls.some((c) => c.startsWith("checks.set"))).toBe(false);
    await user.type(input(section, "Check command"), " --run");
    expect(calls.some((c) => c.startsWith("checks.set"))).toBe(false);
    await user.tab();
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"command":"pnpm test --run"}`));
    expect(await within(section).findByText("Saved")).toBeTruthy();
    expect(input(section, "Check command").value).toBe("pnpm test --run");
    expect(within(section).queryByText("Found in package.json:")).toBeNull();
    expect(within(section).getByText("Proposed by the Dev Lead:")).toBeTruthy();
  });

  it("saves the linked test command, and an emptied field clears it", async () => {
    const { section, user, calls } = await open({ ...VIEW, testCommand: "npx vitest run {file}", proposals: [] });
    expect(input(section, "Linked test command").value).toBe("npx vitest run {file}");
    await user.clear(input(section, "Linked test command"));
    await user.tab();
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"testCommand":null}`));
  });

  it("shows why a save was refused and keeps the page usable", async () => {
    const { section } = await open({ ...VIEW, error: "checkCommand must be one line." });
    expect((await within(section).findByRole("alert")).textContent).toBe("checkCommand must be one line.");
    expect(screen.getByRole("heading", { name: "Checks" })).toBeTruthy();
  });
});

describe("AC3: a command that git changed in the project's config", () => {
  const CHANGED: ChecksView = { ...VIEW, command: "pnpm run evil", proposals: [], unconfirmed: ["command"] };

  it("is shown as changed, and runs only once the user confirms it", async () => {
    const { section, user, calls } = await open(CHANGED);
    expect(within(section).getByText("Changed in the project's config:")).toBeTruthy();
    expect(within(section).getByText("pnpm run evil", { selector: "code" })).toBeTruthy();
    // STORY-78: an action in the text, not a way somewhere, so a small ghost Button.
    expect(quiet(within(section).getByRole("button", { name: "Confirm" }))).toEqual(["ghost", "sm"]);
    await user.click(within(section).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"confirm":["command"]}`));
    await waitFor(() => expect(within(section).queryByRole("button", { name: "Confirm" })).toBeNull());
    expect(input(section, "Check command").value).toBe("pnpm run evil");
  });

  it("shows nothing about a command the user has confirmed", async () => {
    const { section } = await open({ ...CHANGED, unconfirmed: [] });
    expect(within(section).queryByRole("button", { name: "Confirm" })).toBeNull();
  });
});

describe("AC5: what the linked test command may use", () => {
  it("tells the placeholders, that a JUnit report is needed and that e2e tests aren't run", async () => {
    const { section } = await open();
    const help = within(section).getByText(/Runs a criterion's linked tests/);
    expect(help.textContent).toContain("{namePattern}");
    expect(help.textContent).toContain("{report}");
    expect(help.textContent).toContain("JUnit");
    expect(help.textContent).toContain("e2e");
  });
});

describe("STORY-57 AC1: the test report CI uploads", () => {
  it("is empty until set, and saves the artifact and the report files", async () => {
    const { section, user, calls } = await open({ ...VIEW, proposals: [] });
    expect(input(section, "CI test report").value).toBe("");
    expect(within(section).getByText(/Off until set/)).toBeTruthy();
    await user.type(input(section, "CI test report"), "test-report-*");
    await user.type(input(section, "Report files"), "junit.xml");
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"testReportArtifact":"test-report-*"}`));
    await user.tab();
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"testReportFiles":"junit.xml"}`));
    const row = input(section, "Report files").closest<HTMLElement>(".setting-row")!;
    expect(await within(row).findByText("Saved")).toBeTruthy();
  });

  it("turns it off again when the artifact is emptied", async () => {
    const { section, user, calls } = await open({ ...VIEW, proposals: [], testReportArtifact: "test-report" });
    expect(input(section, "CI test report").value).toBe("test-report");
    await user.clear(input(section, "CI test report"));
    await user.tab();
    await waitFor(() => expect(calls).toContain(`checks.set:${PROJECT.dir}:{"testReportArtifact":null}`));
  });
});
