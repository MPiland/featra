/**
 * STORY-11 (the window's side): a story's PR chip on its card and its Work row, labelled with the PR number, linking to
 * the PR with its state and checks, the full URL on hover; the card's Create PR and why opening failed; and a read of
 * the open PRs asked for when the window regains focus. The real App over a fake host whose server hands the window
 * the PR's state (reading it through gh is proved by the server's tests).
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { provenEvent, recordEvidence, type Card, type CardPr } from "@featra/work-format";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { PROJECT, findWorkList, renderApp, findCard } from "../harness.tsx";
import { cardOf, LEGACY_PR, PLAN } from "../work-fixtures.ts";

afterEach(cleanup);

const STORY = "STORY-2";
const URL = "https://github.com/acme/app/pull/14";
const cards = (pr: string | null): Card[] =>
  PLAN.map((spec) =>
    spec.id === STORY ? Object.assign(cardOf(Object.assign({}, spec, { status: "In Review" })), { pr }) : cardOf(spec),
  );
const OPEN_FAILING: CardPr = {
  status: { state: "open", checks: "failing" },
  create: false,
  opening: false,
  note: null,
};

async function workRow(pr: string | null, state?: CardPr) {
  const app = renderApp({
    cards: { [PROJECT.dir]: cards(pr) },
    ...(state ? { cardPrs: { [STORY]: state } } : {}),
  });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Cards and the feature list" }));
  const row = screen.getByRole("button", { name: "Open a folder" }).closest('[role="row"]') as HTMLElement;
  return { ...app, row };
}

async function openCard(pr: string | null, state?: CardPr) {
  const app = await workRow(pr, state);
  await app.user.click(screen.getByRole("button", { name: "Open a folder" }));
  const pane = await findCard(`${STORY} card`);
  const section = await within(pane).findByRole("region", { name: "PR" });
  return { ...app, pane, section };
}

describe("AC3: the PR chip", () => {
  it("on the card is the PR number linking to the PR, with its state, its checks and the URL on hover", async () => {
    const { section, user, calls } = await openCard(URL, OPEN_FAILING);
    const link = within(section).getByRole("link", { name: "#14" });
    expect(link.getAttribute("href")).toBe(URL);
    expect(link.getAttribute("title")).toBe(URL);
    expect(section.textContent).not.toContain(URL);
    expect(within(section).getByText("Open")).toBeTruthy();
    expect(within(section).getByText("Checks failing")).toBeTruthy();
    await user.click(link);
    expect(calls).toContain(`openExternal:${URL}`);
  });

  it("on the story's Work row is the PR number, its state, and its checks as a mark that says itself", async () => {
    const { row, user, calls } = await workRow(URL, {
      ...OPEN_FAILING,
      status: { state: "merged", checks: "passing" },
    });
    const link = within(row).getByRole("link", { name: "#14" });
    expect(link.getAttribute("title")).toBe(URL);
    expect(row.textContent).not.toContain(URL);
    expect(within(row).getByText("Merged")).toBeTruthy();
    expect(within(row).getByRole("img", { name: "Checks passing" }).getAttribute("title")).toBe("Checks passing");
    await user.click(link);
    expect(calls).toContain(`openExternal:${URL}`);
  });

  it("before its first read, or in local mode, is the link alone", async () => {
    const { section } = await openCard(URL);
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
    expect(within(section).queryByText("Open")).toBeNull();
    expect(within(section).queryByText(/Checks/)).toBeNull();
  });
});

describe("a pr recorded as the number alone, as older cards have it", () => {
  it("shows #N as text with no link, on the Work row and the card", async () => {
    const app = renderApp({ cards: { [PROJECT.dir]: [...PLAN, LEGACY_PR].map(cardOf) } });
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Cards and the feature list" }));
    const row = screen.getByRole("button", { name: "Older card" }).closest('[role="row"]') as HTMLElement;
    expect(within(row).getByText("#15")).toBeTruthy();
    expect(within(row).queryByRole("link")).toBeNull();
    await app.user.click(screen.getByRole("button", { name: "Older card" }));
    const pane = await findCard("STORY-5 card");
    const section = await within(pane).findByRole("region", { name: "PR" });
    expect(within(section).getByText("#15")).toBeTruthy();
    expect(within(section).queryByRole("link")).toBeNull();
  });
});

// Spec change (review of STORY-79): a story in review has its Create PR in the card's missing-evidence line, which owns
// it while it offers it (one action, one place); the PR section leaves its own copy out then.
const missing = (pane: HTMLElement) => within(pane).getByRole("group", { name: "Missing evidence" });

describe("why the story's branch wasn't sent to the PR it has (BUG-117)", () => {
  it("is on its card, beside the PR", async () => {
    const note = "The PR has commits the story's branch doesn't. Bring them into the branch to send it again.";
    const { section } = await openCard(URL, { ...OPEN_FAILING, note });
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
    expect(within(section).getByText(note)).toBeTruthy();
  });
});

describe("Verified on a proven story whose PR's checks failed (BUG-140)", () => {
  it("is empty on its card and its Work row, as the line below the steps says", async () => {
    const at = "2026-11-03T00:00:00Z";
    const provenCards = cards(URL).map((c) =>
      c.id === STORY
        ? recordEvidence(
            { ...c, acs: [{ text: "It opens", done: true, test: "test/a.test.ts" }] },
            provenEvent(1),
            "system",
            at,
          )
        : c,
    );
    const app = renderApp({ cards: { [PROJECT.dir]: provenCards }, cardPrs: { [STORY]: OPEN_FAILING } });
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Cards and the feature list" }));
    const open = screen.getByRole("button", { name: "Open a folder" });
    const pips = open.closest('[role="row"]')!.querySelector<HTMLElement>(".ladder-pips")!;
    expect(pips.dataset.tip).toBe(EVIDENCE_COPY.rowTip("proven", 1, 1, true));
    expect(pips.textContent).not.toContain("Verified");
    await app.user.click(open);
    const pane = await findCard(`${STORY} card`);
    const steps = within(within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Reported: yes", "Verified: no", "Proven: yes", "Accepted: no"]);
    expect(missing(pane).textContent).toContain("Not verified: the PR's checks failed.");
  });
});

describe("AC2: Create PR", () => {
  it("is offered when the server says so, and asks the server to open the PR", async () => {
    const { pane, section, user, calls } = await openCard(null, {
      status: null,
      create: true,
      opening: false,
      note: null,
    });
    expect(within(section).queryByRole("button", { name: "Create PR" })).toBeNull();
    await user.click(within(missing(pane)).getByRole("button", { name: "Create PR" }));
    await waitFor(() => expect(calls).toContain(`createPr:${PROJECT.dir}:${STORY}`));
  });

  it("isn't offered while the PR opens, or once the story has one", async () => {
    const opening = await openCard(null, { status: null, create: false, opening: true, note: null });
    expect(within(opening.section).getByRole("status").textContent).toBe("Opening PR…");
    expect(within(opening.section).queryByRole("button", { name: "Create PR" })).toBeNull();
    cleanup();
    const has = await openCard(URL, OPEN_FAILING);
    expect(within(has.section).queryByRole("button", { name: "Create PR" })).toBeNull();
  });

  it("shows why opening it failed, and why a Create PR was refused", async () => {
    const note = "Couldn't open the PR: HTTP 403";
    const app = renderApp({
      cards: { [PROJECT.dir]: cards(null) },
      cardPrs: { [STORY]: { status: null, create: true, opening: false, note } },
      review: { createPr: async () => ({ ok: false, error: "This story already has a PR." }) },
    });
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Cards and the feature list" }));
    await app.user.click(screen.getByRole("button", { name: "Open a folder" }));
    const pane = await findCard(`${STORY} card`);
    const section = await within(pane).findByRole("region", { name: "PR" });
    expect(within(section).getByText(note)).toBeTruthy();
    await app.user.click(within(missing(pane)).getByRole("button", { name: "Create PR" }));
    expect((await within(missing(pane)).findByRole("alert")).textContent).toBe("This story already has a PR.");
  });
});

describe("a PR merged into another branch than the feature's (BUG-104)", () => {
  const gone: CardPr = {
    status: { state: "merged", checks: "passing" },
    create: true,
    opening: false,
    note: null,
    elsewhere: "release/1",
  };

  it("stays shown, with where it went, and Create PR is offered once, in the missing evidence", async () => {
    const { pane, section, user, calls } = await openCard(URL, gone);
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
    expect(section.textContent).toContain("The PR was merged into release/1, so its feature doesn't have the work.");
    expect(within(section).queryByRole("button", { name: "Create PR" })).toBeNull();
    expect(missing(pane).textContent).toContain("Not verified: the PR was merged into another branch.");
    await user.click(within(missing(pane)).getByRole("button", { name: "Create PR" }));
    await waitFor(() => expect(calls).toContain(`createPr:${PROJECT.dir}:${STORY}`));
  });

  it("never reads as merged well: its row and its card name the branch as a warning, with no tick", async () => {
    const { row, section } = await openCard(URL, gone);
    for (const place of [row, section]) {
      expect(within(place).getByText("Merged into release/1").className).toContain("tone-attention");
      expect(within(place).queryByText("Merged")).toBeNull();
      expect(within(place).queryByRole("img", { name: "Checks passing" })).toBeNull();
      expect(within(place).queryByText("Checks passing")).toBeNull();
    }
  });

  it("says that the new one is opening, and why it couldn't open", async () => {
    const opening = await openCard(URL, { ...gone, create: false, opening: true });
    expect(within(opening.section).getByRole("status").textContent).toBe("Opening PR…");
    expect(within(opening.section).getByRole("link", { name: "#14" })).toBeTruthy();
    cleanup();
    const failed = await openCard(URL, { ...gone, note: "Couldn't open the PR: HTTP 403" });
    expect(within(failed.section).getByText("Couldn't open the PR: HTTP 403")).toBeTruthy();
  });
});

describe("a PR closed with its branch deleted on GitHub (BUG-117)", () => {
  const note =
    "featra/story-1 isn't on GitHub any more. Create PR sends it again and opens a new PR in place of the closed one.";
  const closed: CardPr = { status: { state: "closed", checks: "passing" }, create: true, opening: false, note };

  it("stays shown, with what Create PR does, and it is offered once, in the missing evidence", async () => {
    const { pane, section, user, calls } = await openCard(URL, closed);
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
    expect(within(section).getByText(note)).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Create PR" })).toBeNull();
    expect(missing(pane).textContent).toContain("Not verified: the PR was closed.");
    await user.click(within(missing(pane)).getByRole("button", { name: "Create PR" }));
    await waitFor(() => expect(calls).toContain(`createPr:${PROJECT.dir}:${STORY}`));
  });

  it("says that the new one is opening, beside the closed one", async () => {
    const { section } = await openCard(URL, { ...closed, create: false, opening: true, note: null });
    expect(within(section).getByRole("status").textContent).toBe("Opening PR…");
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
  });

  it("offers nothing when the server doesn't, as when its branch is still there", async () => {
    const { pane, section } = await openCard(URL, { ...closed, create: false, note: null });
    expect(within(section).getByRole("link", { name: "#14" })).toBeTruthy();
    expect(within(pane).queryByRole("button", { name: "Create PR" })).toBeNull();
  });
});

describe("AC4: reading PRs when the window regains focus", () => {
  it("asks the server for a read each time the window is focused", async () => {
    const { calls } = await workRow(URL, OPEN_FAILING);
    expect(calls.filter((c) => c === "refreshPrs")).toHaveLength(0);
    fireEvent.focus(window);
    fireEvent.focus(window);
    expect(calls.filter((c) => c === "refreshPrs")).toHaveLength(2);
  });
});
