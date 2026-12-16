/** BUG-76: while the server can't be reached and no list has come, Work says why and doesn't call the project empty. */
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_WORK_LIST } from "@featra/work-format/work-list";
import { SERVER_UNAVAILABLE, WORK_COPY } from "../../src/bridge.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { PLAN, workList } from "../work-fixtures.ts";

afterEach(cleanup);

const region = () => screen.findByRole("region", { name: "Work list" });
const unreachable = { [PROJECT.dir]: SERVER_UNAVAILABLE };

describe("Work while the server can't be reached (BUG-76)", () => {
  it("shows the error alone until a list arrives, then the list", async () => {
    const { pushWork } = renderApp({ workUnreachable: unreachable });
    await region();
    expect((await screen.findByRole("alert")).textContent).toContain(SERVER_UNAVAILABLE);
    expect(screen.queryByText(WORK_COPY.empty)).toBeNull();
    pushWork(PROJECT.dir, workList(PLAN));
    expect(await screen.findByRole("button", { name: "Cards and the feature list" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says a project with no cards is empty once its list has come, even with a later error", async () => {
    const { pushWork } = renderApp({ workUnreachable: unreachable });
    await region();
    await screen.findByRole("alert");
    pushWork(PROJECT.dir, workList([]));
    expect(await screen.findByText(WORK_COPY.empty)).toBeTruthy();
    pushWork(PROJECT.dir, { list: EMPTY_WORK_LIST, error: SERVER_UNAVAILABLE });
    expect((await screen.findByRole("alert")).textContent).toContain(SERVER_UNAVAILABLE);
    expect(screen.getByText(WORK_COPY.empty)).toBeTruthy();
  });
});
