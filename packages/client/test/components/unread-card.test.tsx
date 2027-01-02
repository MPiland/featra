/**
 * BUG-157: while a feature's worktree has lost its files, its row and its card say so and offer nothing that writes. Real
 * App over the fake host, whose lists and cards work-format builds.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { copyKey, DRAFTED_BY, MAIN } from "@featra/work-format";
import { WORK_COPY } from "../../src/work-list.ts";
import { LOST_WORDS } from "../card-server.ts";
import { findCard, findChat, findWorkList, PROJECT, renderApp } from "../harness.tsx";
import { cardOf, PLAN, workList } from "../work-fixtures.ts";

afterEach(cleanup);

const cards = (feature: string, story = "New") => ({
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: feature, title: "Delegation" }),
    cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: story, title: "Spawn five" }),
  ],
});
type Host = Parameters<typeof renderApp>[0];
const LOST = ["FEAT-2", "STORY-5"];
const row = (id: string) => document.querySelector(`[data-card="${id}"]`) as HTMLElement;
/** The names of the buttons in `el`. */
const buttons = (el: HTMLElement) =>
  within(el)
    .queryAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent);

async function opened(feature: string, lost: string[], story = "New", host: Host = {}) {
  const app = renderApp({ cards: cards(feature, story), lost, ...host });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  return app;
}

describe("a feature whose worktree's folder is missing", () => {
  it("says so on its row, and has no Open to start it", async () => {
    await opened("approved", []);
    expect(buttons(row("FEAT-2"))).toContain("Open FEAT-2");
    expect(within(row("FEAT-2")).queryByText(WORK_COPY.folderMissing)).toBeNull();
    cleanup();
    await opened("approved", LOST);
    expect(within(row("FEAT-2")).getByText(WORK_COPY.folderMissing)).toBeTruthy();
    expect(buttons(row("FEAT-2"))).not.toContain("Open FEAT-2");
  });

  it("has no Review on its row or card, and no Start on its stories", async () => {
    const app = await opened("active", []);
    expect(buttons(row("FEAT-2"))).toContain("Review FEAT-2");
    expect(buttons(row("STORY-5"))).toContain("Start STORY-5");
    await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
    expect(buttons(await findCard("STORY-5 card"))).toContain("Start STORY-5");
    cleanup();

    const lost = await opened("active", LOST);
    expect(buttons(row("FEAT-2"))).not.toContain("Review FEAT-2");
    expect(buttons(row("STORY-5"))).not.toContain("Start STORY-5");
    await lost.user.click(screen.getByRole("button", { name: "Spawn five" }));
    const pane = await findCard("STORY-5 card");
    expect(buttons(pane)).not.toContain("Start STORY-5");
    expect(within(pane).queryAllByRole("combobox")).toEqual([]);
  });

  it.each([["its feature", ["FEAT-2"]] as const, ["it", ["STORY-5"]] as const])(
    "has no Start on a story when only %s can't be read",
    async (_what, lost) => {
      await opened("active", [...lost]);
      expect(buttons(row("STORY-5"))).not.toContain("Start STORY-5");
    },
  );

  it("has no Review on the feature's own card", async () => {
    for (const lost of [[], LOST]) {
      const app = await opened("active", lost);
      await app.user.click(screen.getByRole("button", { name: "Feature progress of FEAT-2" }));
      const progress = await screen.findByRole("complementary", { name: "FEAT-2 progress" });
      await app.user.click(within(progress).getByRole("button", { name: "FEAT-2 card" }));
      const names = buttons(await findCard("FEAT-2 card"));
      expect(names.includes("Review FEAT-2")).toBe(lost.length === 0);
      cleanup();
    }
  });

  it("has no Review draft on a drafted feature, whose badge stays", async () => {
    const draft = {
      ...cardOf({ id: "FEAT-2", type: "feature", status: "draft", title: "Delegation" }),
      extra: { [DRAFTED_BY]: "c1" },
    };
    for (const lost of [[], ["FEAT-2"]]) {
      renderApp({ cards: { [PROJECT.dir]: [draft] }, lost });
      await findWorkList();
      expect(within(row("FEAT-2")).getByRole("img", { name: "FEAT-2 draft, needs review" })).toBeTruthy();
      expect(buttons(row("FEAT-2")).includes("Review draft FEAT-2")).toBe(lost.length === 0);
      cleanup();
    }
  });
});

describe("a feature whose cards are gone from a folder that is there", () => {
  it("says on its row that its files are missing", async () => {
    await opened("active", LOST, "New", { lostAs: "files" });
    expect(within(row("FEAT-2")).getByText("Files missing")).toBeTruthy();
    expect(within(row("FEAT-2")).queryByText(WORK_COPY.folderMissing)).toBeNull();
  });
});

describe("a story's agent while its card is only shown", () => {
  const session = "story-chat-1";

  /** STORY-5's agent works, then its cards can't be read any more. */
  async function working() {
    const lost: string[] = [];
    const app = await opened("active", lost);
    await app.user.click(await screen.findByRole("button", { name: "Start STORY-5" }));
    await within(row("STORY-5")).findByRole("button", { name: "Open the session of STORY-5" });
    app.chats.emit(session, { type: "user", text: "Do STORY-5." }, { type: "started", model: "opus" });
    await within(row("STORY-5")).findByRole("button", { name: "Stop STORY-5" });
    /** The server sees the cards as read or not, and pushes them. */
    const see = (ids: string[]) => {
      lost.splice(0, lost.length, ...ids);
      for (const card of app.cardsIn(PROJECT.dir)) app.pushCard(PROJECT.dir, card);
    };
    return { app, see };
  }

  it("can be stopped while it works, and not resumed once it ended, on its row", async () => {
    const { app, see } = await working();
    see(LOST);
    expect(buttons(row("STORY-5"))).toContain("Stop STORY-5");
    // It had just started: its last commit names no agent yet.
    expect(buttons(row("STORY-5"))).not.toContain("Open the session of STORY-5");
    app.chats.emit(session, { type: "turn-end", outcome: "failed" });
    await waitFor(() => expect(buttons(row("STORY-5"))).not.toContain("Stop STORY-5"));
    expect(buttons(row("STORY-5"))).not.toContain("Resume STORY-5");
    see([]);
    expect(buttons(row("STORY-5"))).toContain("Resume STORY-5");
  });

  it("can be stopped from its card, which says which folder is missing", async () => {
    const { app, see } = await working();
    see(LOST);
    await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
    const pane = await findCard("STORY-5 card");
    expect(within(pane).getByText(LOST_WORDS.folder)).toBeTruthy();
    expect(buttons(pane)).toContain("Stop STORY-5");
  });

  it("follows the same rule in its session", async () => {
    const { app, see } = await working();
    await app.user.click(within(row("STORY-5")).getByRole("button", { name: "Open the session of STORY-5" }));
    const chat = await findChat("Developer");
    see(LOST);
    await within(chat).findByRole("button", { name: "Stop STORY-5" });
    app.chats.emit(session, { type: "turn-end", outcome: "failed" });
    await waitFor(() => expect(buttons(chat)).not.toContain("Stop STORY-5"));
    expect(buttons(chat)).not.toContain("Resume STORY-5");
    see([]);
    expect(await within(chat).findByRole("button", { name: "Resume STORY-5" })).toBeTruthy();
  });
});

describe("an edit to another copy of a card only shown", () => {
  it("can be discarded, not applied", async () => {
    const path = ".featra/cards/STORY-2.md";
    const owner = { kind: "feature", branch: "feature/2-x" } as const;
    const list = workList(PLAN, [{ cardId: "STORY-2", location: MAIN, path, owner }]);
    renderApp({ work: { [PROJECT.dir]: list } });
    await findWorkList();
    expect(screen.getByRole("button", { name: WORK_COPY.apply })).toBeTruthy();
    cleanup();
    const unread = list.stale.map((s) => ({ ...s, unread: true as const }));
    expect(unread.map((s) => s.key)).toEqual([copyKey(MAIN, path)]);
    renderApp({ work: { [PROJECT.dir]: { ...list, stale: unread } } });
    await findWorkList();
    expect(screen.queryByRole("button", { name: WORK_COPY.apply })).toBeNull();
    expect(screen.getByRole("button", { name: WORK_COPY.discard })).toBeTruthy();
  });
});
