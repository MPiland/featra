/** BUG-49: the Work list is busy while the project's cards load, and its rows come with them. */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SERVER_UNAVAILABLE, WORK_COPY } from "../../src/bridge.ts";
import { PROJECT, findWorkList, renderApp } from "../harness.tsx";
import { PLAN, workList } from "../work-fixtures.ts";

afterEach(cleanup);

const feature = "Cards and the feature list";

describe("the Work list while its cards load (BUG-49)", () => {
  it("is busy, saying Loading, until the cards land; then it shows their rows and isn't busy", async () => {
    renderApp({ work: { [PROJECT.dir]: workList(PLAN) } });
    const loading = screen.getByRole("region", { name: WORK_COPY.region, busy: true });
    expect(loading.textContent).toContain(WORK_COPY.loading);
    expect(screen.queryByRole("button", { name: feature })).toBeNull();
    const list = await findWorkList();
    expect(list).toBe(loading);
    expect(within(list).getByRole("button", { name: feature })).toBeTruthy();
    expect(list.textContent).not.toContain(WORK_COPY.loading);
  });

  it("isn't busy once the server says why it can't list the cards", async () => {
    renderApp({ workUnreachable: { [PROJECT.dir]: SERVER_UNAVAILABLE } });
    const list = await findWorkList();
    expect(within(list).getByRole("alert").textContent).toContain(SERVER_UNAVAILABLE);
    expect(list.textContent).not.toContain(WORK_COPY.loading);
  });
});
