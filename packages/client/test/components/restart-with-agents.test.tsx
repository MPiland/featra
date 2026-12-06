/**
 * STORY-91: Restart to update with agents at work, through the real App. The chats are the fake server's
 * (chat-server.ts), folded by work-format's real rules and counted with its real `workingAgents`; the update is the
 * fake host's (STORY-89), which records the install.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { UpdateState } from "../../src/bridge.ts";
import { RESTART_COPY } from "../../src/updates.ts";
import { renderApp, sidebar } from "../harness.tsx";
import { item, openPath } from "../menu-harness.ts";
import { startChat, type App } from "./answer-card-helpers.tsx";

afterEach(cleanup);

/** The window's title bar: a chat's own header is a banner too, so it is found by its class. */
const titleBar = () => document.querySelector<HTMLElement>(".titlebar")!;
const READY: UpdateState = { kind: "ready", version: "0.2.0" };
const RESTART = { name: "Restart to update" };
const installs = (app: App) => app.calls.filter((c) => c === "updates.install").length;
const prompt = () => screen.queryByRole("dialog", RESTART);
const inPrompt = (name: string) => within(prompt()!).getByRole("button", { name });
const restartButton = () => within(titleBar()).getByRole("button", RESTART);
const turnEnds = (app: App, chat: string) => app.chats.emit(chat, { type: "turn-end", outcome: "done" });

/** The App with an update ready and `working` Developer chats whose turns are running (chat-1, chat-2, …). */
async function withAgents(working: number, opts: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp({ update: READY, ...opts });
  for (let i = 1; i <= working; i += 1) await startChat(app, `task ${i}`);
  await within(titleBar()).findByRole("button", RESTART);
  return app;
}

/** Clicks the title bar's Restart to update; the prompt it opens, if any. */
async function clickRestart(app: App) {
  await app.user.click(restartButton());
  return prompt();
}

describe("AC1: with agents working, Restart to update asks first and says how many", () => {
  it("names one agent in the singular, with Cancel focused first and nothing installed", async () => {
    const app = await withAgents(1);
    const dialog = await clickRestart(app);
    expect(dialog).not.toBeNull();
    expect(within(dialog!).getByText("1 agent is working. Restart anyway?")).toBeTruthy();
    expect(
      within(dialog!)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Cancel", "Restart anyway", "Restart when it finishes"]);
    expect(document.activeElement).toBe(inPrompt("Cancel"));
    expect(installs(app)).toBe(0);
  });

  it("counts two agents in the plural", async () => {
    const app = await withAgents(2);
    const dialog = await clickRestart(app);
    expect(within(dialog!).getByText("2 agents are working. Restart anyway?")).toBeTruthy();
    expect(within(dialog!).getByRole("button", { name: "Restart when they finish" })).toBeTruthy();
  });

  it("Restart anyway installs at once", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt(RESTART_COPY.anyway));
    expect(installs(app)).toBe(1);
    expect(prompt()).toBeNull();
  });

  it("Cancel and Escape close the prompt and install nothing", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt(RESTART_COPY.cancel));
    expect(prompt()).toBeNull();
    await clickRestart(app);
    await app.user.keyboard("{Escape}");
    expect(prompt()).toBeNull();
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(0);
    expect(restartButton()).toBeTruthy();
  });
});

describe("AC2: Restart when they finish waits until no agent is working", () => {
  it("shows the wait in the title bar, and restarts once the last agent finishes", async () => {
    const app = await withAgents(2);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when they finish"));
    expect(prompt()).toBeNull();
    expect(within(titleBar()).getByRole("status").textContent).toBe(RESTART_COPY.waiting);
    expect(within(titleBar()).queryByRole("button", RESTART)).toBeNull();
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(0);
    turnEnds(app, "chat-2");
    expect(installs(app)).toBe(1);
  });

  it("can be cancelled: the button comes back, and nothing restarts when the agent finishes", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    await app.user.click(within(titleBar()).getByRole("button", { name: RESTART_COPY.cancelLabel }));
    expect(within(titleBar()).queryByRole("status")).toBeNull();
    expect(restartButton()).toBeTruthy();
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(0);
  });

  it("says the agents have finished when they did while the prompt was open, and restarts at once", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    turnEnds(app, "chat-1");
    expect(within(prompt()!).getByText("No agents are working now. Restart now?")).toBeTruthy();
    expect(
      within(prompt()!)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Cancel", "Restart now"]);
    expect(installs(app)).toBe(0);
    await app.user.click(inPrompt("Restart now"));
    expect(installs(app)).toBe(1);
  });

  it("moves focus to Cancel restart as the wait starts, and back to Restart to update when it's cancelled", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    const cancel = within(titleBar()).getByRole("button", { name: RESTART_COPY.cancelLabel });
    expect(document.activeElement).toBe(cancel);
    await app.user.click(cancel);
    expect(document.activeElement).toBe(restartButton());
  });

  it("puts focus back on Restart to update when the wait ends by itself with focus on Cancel restart", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    expect(document.activeElement).toBe(within(titleBar()).getByRole("button", { name: RESTART_COPY.cancelLabel }));
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(1);
    expect(document.activeElement).toBe(restartButton());
  });

  it("leaves focus where it is when the wait ends by itself with focus elsewhere", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    const composer = screen.getByRole("textbox", { name: "Message" });
    await app.user.click(composer);
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(1);
    expect(document.activeElement).toBe(composer);
  });

  it("has its live region in the title bar, empty, before the wait starts, so the wait is announced", async () => {
    const app = await withAgents(1);
    const region = titleBar().querySelector(".tb-update-wait[aria-live='polite']");
    expect(region?.textContent).toBe("");
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    expect(titleBar().querySelector(".tb-update-wait[aria-live='polite']")).toBe(region);
    expect(within(titleBar()).getByRole("status")).toBe(region);
    expect(region?.textContent).toBe(RESTART_COPY.waiting);
  });

  it("ends with the update: one no longer ready never installs later unasked", async () => {
    const app = await withAgents(1);
    await clickRestart(app);
    await app.user.click(inPrompt("Restart when it finishes"));
    app.pushUpdate({ kind: "none" });
    expect(within(titleBar()).queryByRole("status")).toBeNull();
    app.pushUpdate(READY);
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(0);
    expect(restartButton()).toBeTruthy();
  });
});

describe("AC3: with no agents working, it restarts straight away", () => {
  it("installs on the click, asking nothing, once the agent's turn has ended", async () => {
    const app = await withAgents(1);
    turnEnds(app, "chat-1");
    expect(await clickRestart(app)).toBeNull();
    expect(installs(app)).toBe(1);
  });

  it("installs on the click when the server can't say how many are working", async () => {
    const app = await withAgents(0, { workingError: true });
    expect(await clickRestart(app)).toBeNull();
    expect(installs(app)).toBe(1);
  });
});

describe("AC4: an agent waiting on you counts only while its turn is running", () => {
  it("counts a chat waiting on an approval mid-turn", async () => {
    const app = await withAgents(1);
    app.chats.emit("chat-1", {
      type: "approval",
      id: "t1",
      name: "Bash",
      input: { command: "npm test" },
      forChat: false,
    });
    const dialog = await clickRestart(app);
    expect(within(dialog!).getByText("1 agent is working. Restart anyway?")).toBeTruthy();
  });

  it("doesn't count a chat waiting on your reply: its turn has ended", async () => {
    const app = await withAgents(2);
    turnEnds(app, "chat-2");
    const dialog = await clickRestart(app);
    expect(within(dialog!).getByText("1 agent is working. Restart anyway?")).toBeTruthy();
  });
});

/** The chat list's rows showing the words `marker`. */
const marked = (marker: string) =>
  within(sidebar())
    .queryAllByText(marker)
    .map((m) => m.closest("li")?.querySelector<HTMLElement>("[data-chat]")?.dataset.chat);

describe("the chat list shows which agents the prompt counts", () => {
  it("marks every working row Working, one asking you too, so the Working and Queued rows make the count", async () => {
    const app = await withAgents(3);
    turnEnds(app, "chat-2");
    app.chats.emit("chat-3", {
      type: "approval",
      id: "t1",
      name: "Bash",
      input: { command: "npm test" },
      forChat: false,
    });
    const working = marked("Working");
    expect(new Set(working)).toEqual(new Set(["chat-1", "chat-3"]));
    expect(working).toHaveLength(2);
    // The row asking you keeps its dot beside the marker.
    expect(
      within(sidebar())
        .getByRole("button", { name: /task 3/ })
        .querySelector(".chat-dot"),
    ).not.toBeNull();
    const queued = marked("Queued");
    const dialog = await clickRestart(app);
    expect(
      within(dialog!).getByText(`${working.length + queued.length} agents are working. Restart anyway?`),
    ).toBeTruthy();
  });

  it("keeps a working row's name its title: the marker describes the row instead", async () => {
    await withAgents(1);
    const row = within(sidebar()).getByRole("button", { name: "task 1", description: "Working" });
    expect(row.textContent).toBe("task 1");
    expect(within(sidebar()).queryByRole("button", { name: /Working/ })).toBeNull();
  });
});

describe("AC5: Check for Updates' Restart to update goes the same way", () => {
  it("asks first from the dialog too, and its choice restarts once the agent finishes", async () => {
    const app = await withAgents(1);
    // Work in front, so the window's title bar is the only banner the menu harness finds.
    await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
    await openPath(app.user, "Help");
    await app.user.click(item("Check for Updates"));
    app.pushCheck(READY);
    const check = screen.getByRole("dialog", { name: "Check for Updates" });
    await app.user.click(within(check).getByRole("button", RESTART));
    expect(screen.queryByRole("dialog", { name: "Check for Updates" })).toBeNull();
    expect(within(prompt()!).getByText("1 agent is working. Restart anyway?")).toBeTruthy();
    expect(installs(app)).toBe(0);
    await app.user.click(inPrompt("Restart when it finishes"));
    expect(within(titleBar()).getByRole("status").textContent).toBe(RESTART_COPY.waiting);
    turnEnds(app, "chat-1");
    expect(installs(app)).toBe(1);
  });
});
