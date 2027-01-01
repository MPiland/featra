/**
 * STORY-26: the Changes pane beside a chat. The real App over a fake host: what a folder changed is what the test says,
 * what git says is proved in the server's tests.
 */
import { cleanup, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOLDER_CHANGES_COPY as COPY } from "@featra/work-format/folder-changes";
import { changed, listed } from "../changes-fake.ts";
import { findCard, findWorkList, PROJECT } from "../harness.tsx";
import { item, labels, menuAt, openPath } from "../menu-harness.ts";
import { BROWSER_COPY } from "../../src/browser.ts";
import { cards as storyCards, startChat, startStory } from "../progress-fixtures.tsx";
import { browserPane } from "./browser-steps.tsx";
import { chatOpen, files, findPane, pane, row, toggle } from "./changes-steps.tsx";
import { drafted, BUILT, FEATURE } from "./draft-fixture.ts";

afterEach(cleanup);

/** View, opened by the title bar's button: a docked pane has a header of its own, so `openPath` can't tell which is the bar. */
const openView = async (user: UserEvent) => {
  await user.click(screen.getByRole("button", { name: "Menu" }));
  await openPath(user, "View");
};
const stops = () => screen.getByRole("list", { name: COPY.list }).querySelectorAll('[tabindex="0"]').length;

describe("AC1: opening and closing", () => {
  it("opens from the header, shows it is open, and gives the button focus back on closing", async () => {
    const app = await chatOpen();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(app.chats.changes.watching("chat-1")).toBe(0);
    await app.user.click(toggle());
    const opened = await findPane();
    expect(document.activeElement).toBe(opened);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().getAttribute("aria-controls")).toBe(opened.id);
    expect(app.chats.changes.watching("chat-1")).toBe(1);
    await app.user.click(within(opened).getByRole("button", { name: COPY.close }));
    expect(pane()).toBeNull();
    expect(document.activeElement).toBe(toggle());
    // Closed, nothing follows the folder.
    expect(app.chats.changes.watching("chat-1")).toBe(0);
    await app.user.click(toggle());
    await findPane();
    await app.user.keyboard("{Escape}");
    expect(pane()).toBeNull();
    await app.user.click(toggle());
    await findPane();
    await app.user.click(toggle());
    expect(pane()).toBeNull();
  });

  it.each([
    ["win32", "{Control>}{Shift>}d{/Shift}{/Control}", "ChangesCtrl+Shift+D"],
    ["darwin", "{Meta>}{Shift>}d{/Shift}{/Meta}", "Changes⇧⌘D"],
  ])("opens and closes with the keyboard and from View on %s", async (platform, keys, label) => {
    const app = await chatOpen({ platform });
    await app.user.keyboard(keys);
    await findPane();
    await openView(app.user);
    expect(labels(menuAt(1))[1]).toBe(label);
    expect(item(/^Changes/).getAttribute("aria-checked")).toBe("true");
    await app.user.click(item(/^Changes/));
    expect(pane()).toBeNull();
    await openView(app.user);
    expect(item(/^Changes/).getAttribute("aria-checked")).toBe("false");
    await app.user.click(item(/^Changes/));
    await findPane();
    await app.user.keyboard(keys);
    expect(pane()).toBeNull();
  });

  it("isn't in View while no chat is open, and its shortcut does nothing then", async () => {
    const app = await chatOpen();
    await app.user.click(
      within(screen.getByRole("navigation", { name: "Featra" })).getByRole("button", { name: "Work" }),
    );
    await openView(app.user);
    expect(screen.queryByRole("menuitemcheckbox", { name: /^Changes/ })).toBeNull();
    await app.user.keyboard("{Escape}{Escape}{Control>}{Shift>}d{/Shift}{/Control}");
    expect(pane()).toBeNull();
  });

  it("takes the card's place, and the card takes its place", async () => {
    const app = await chatOpen({ cards: { [PROJECT.dir]: [...BUILT, ...drafted("chat-1")] } });
    await app.user.click(await screen.findByRole("button", { name: "Review draft" }));
    await findCard(`${FEATURE} card`);
    await app.user.click(toggle());
    await findPane();
    expect(screen.getAllByRole("complementary")).toHaveLength(1);
    await app.user.click(screen.getByRole("button", { name: "Review draft" }));
    await findCard(`${FEATURE} card`);
    expect(screen.getAllByRole("complementary")).toHaveLength(1);
  });

  it("lets the Browser pane stay beside it", async () => {
    const app = await startChat({ cards: storyCards(null), cardProof: { "STORY-5": { browser: true } } });
    await app.user.click(screen.getByRole("button", { name: "Work" }));
    await findWorkList();
    await startStory(app);
    await app.user.click(screen.getByRole("button", { name: "Open the session of STORY-5" }));
    await app.user.click(await screen.findByRole("button", { name: BROWSER_COPY.open }));
    const browser = await browserPane("STORY-5");
    await app.user.click(toggle());
    await findPane();
    expect(browser.isConnected).toBe(true);
    await app.user.click(toggle());
    expect(pane()).toBeNull();
    expect(browser.isConnected).toBe(true);
  });

  it("stays when the chat drafts a feature, which the header then offers", async () => {
    const app = await chatOpen();
    await app.user.click(toggle());
    await findPane();
    for (const c of drafted("chat-1")) app.pushCard(PROJECT.dir, c);
    await screen.findByRole("button", { name: "Review draft" });
    expect(pane()).not.toBeNull();
    expect(screen.getAllByRole("complementary")).toHaveLength(1);
  });
});

describe("the list", () => {
  let app: Awaited<ReturnType<typeof chatOpen>>;
  beforeEach(async () => {
    app = await chatOpen();
  });
  const open = async () => {
    await app.user.click(toggle());
    return findPane();
  };

  it("AC2: names each file with its lines added and removed, the total and the feature's branch", async () => {
    app.chats.changes.push(
      "chat-1",
      listed([
        changed("src/app.ts", { added: 1200, removed: 8 }),
        changed("new.ts", { status: "added", added: 1, removed: 0 }),
        changed("old.ts", { status: "deleted", added: 0, removed: 3 }),
        changed("logo.png", { status: "added", added: null, removed: null, unshown: "binary" }),
      ]),
    );
    const opened = await open();
    expect(files()).toEqual([
      "MChanged: src/app.ts +1,200 −81,200 lines added, 8 lines removed",
      "ANew: new.ts +1 −01 line added, 0 lines removed",
      "DDeleted: old.ts +0 −30 lines added, 3 lines removed",
      "ANew: logo.png Binary file",
    ]);
    // What a screen reader hears of the first: words, no signs.
    expect(row("app.ts").getAttribute("aria-label")).toBeNull();
    expect(
      within(opened).getByRole("button", { name: "Changed: src/app.ts 1,200 lines added, 8 lines removed" }),
    ).toBeTruthy();
    expect(opened.querySelector(".changes-total")?.textContent).toBe(
      "4 files +1,201 −111,201 lines added, 11 lines removed",
    );
    expect(within(opened).getByText("Since it left feature/14-session-panes")).toBeTruthy();
    expect(within(opened).queryByText(COPY.shared)).toBeNull();
  });

  it("AC3: says other chats may use the project folder too", async () => {
    app.chats.changes.push("chat-1", listed([changed("a.ts")], { kind: "project" }));
    const opened = await open();
    expect(within(opened).getByText("Not committed")).toBeTruthy();
    expect(within(opened).getByText(COPY.shared)).toBeTruthy();
  });

  it.each([
    ["story", { kind: "story", branch: "feature/1" }],
    ["merged", { kind: "merged", branch: "feature/1" }],
    ["project", { kind: "project" }],
  ] as const)("AC6: says a %s with no changes has none", async (kind, scope) => {
    app.chats.changes.push("chat-1", listed([], scope));
    const opened = await open();
    expect(within(opened).getByText(COPY.empty[kind])).toBeTruthy();
    expect(within(opened).queryByRole("list")).toBeNull();
  });

  it("AC6: says a folder isn't made yet, and why changes can't be read; then shows them once they can", async () => {
    app.chats.changes.push("chat-1", { state: "waiting" });
    const opened = await open();
    expect(within(opened).getByText(COPY.waiting)).toBeTruthy();
    app.chats.changes.push("chat-1", { state: "unreadable", reason: "The story's folder is gone." });
    expect(within(opened).getByText("Can't read the changes. The story's folder is gone.")).toBeTruthy();
    app.chats.changes.push("chat-1", listed([changed("a.ts")], { kind: "merged", branch: "feature/1" }));
    expect(within(opened).getByText("Merged into feature/1")).toBeTruthy();
    expect(files()).toHaveLength(1);
  });

  it("keeps the last list while the server can't be reached, and says so", async () => {
    app.chats.changes.push("chat-1", listed([changed("a.ts")]));
    const opened = await open();
    app.chats.changes.drop("chat-1", "Lost the connection.");
    expect(within(opened).getByRole("alert").textContent).toBe(COPY.retrying);
    expect(files()).toHaveLength(1);
    app.chats.changes.push("chat-1", listed([changed("a.ts")]));
    expect(within(opened).queryByRole("alert")).toBeNull();
  });

  it("says how many files it leaves out", async () => {
    const changes = listed([changed("a.ts")]);
    app.chats.changes.push(
      "chat-1",
      changes.state === "files" ? { ...changes, total: { ...changes.total, files: 3 } } : changes,
    );
    const opened = await open();
    expect(within(opened).getByText("2 files more aren't listed.")).toBeTruthy();
  });

  it("is one Tab stop, with the arrows, Home and End between files, and keeps focus as files come and go", async () => {
    app.chats.changes.push("chat-1", listed(["a.ts", "b.ts", "c.ts"].map((p) => changed(p))));
    await open();
    expect(stops()).toBe(1);
    row("a.ts").focus();
    await app.user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(row("b.ts"));
    await app.user.keyboard("{End}");
    expect(document.activeElement).toBe(row("c.ts"));
    await app.user.keyboard("{ArrowDown}{Home}{ArrowUp}");
    expect(document.activeElement).toBe(row("a.ts"));
    await app.user.keyboard("{ArrowDown}{Enter}");
    expect(row("b.ts").getAttribute("aria-current")).toBe("true");
    expect(stops()).toBe(1);
    app.chats.changes.push("chat-1", listed(["0.ts", "a.ts", "b.ts", "c.ts"].map((p) => changed(p))));
    expect(document.activeElement).toBe(row("b.ts"));
    app.chats.changes.push("chat-1", listed(["0.ts", "a.ts", "c.ts"].map((p) => changed(p))));
    expect(document.activeElement).toBe(row("c.ts"));
  });
});
