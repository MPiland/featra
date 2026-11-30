/**
 * STORY-40 (the user's side): an agent drives the Browser pane the user sees. The pane says so, says when the user has
 * taken it, and hands it back; the address bar, back, forward and reload take it; an agent's ask opens the project's
 * pane. Browser tools switch on in Settings for the project, and in a chat's header for that chat. The real App over a
 * fake host (browser-fake.ts) and a fake server (chat-server.ts): the pause itself is the main process's to prove.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BROWSER_COPY } from "../../src/browser.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { DEFAULT_WORK_SETTINGS } from "../../src/bridge.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { cards as storyCards, startChat, startStory } from "../progress-fixtures.tsx";
import { STORY, browserPane, cards, key, openBrowser } from "./browser-steps.tsx";
import { isOn, openSettings, row, switchFor, WORK } from "./settings/helpers.tsx";

afterEach(cleanup);

const URL = "http://localhost:5173/";
/** Lets the fake host's answers land. */
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const bar = (pane: HTMLElement) => within(pane).queryByRole("status");

describe("AC3: the pane shows the agent driving it", () => {
  it("says the agent is using the browser while it drives, and nothing once it stops", async () => {
    const app = await openBrowser();
    expect(bar(app.pane)).toBeNull();
    await app.browser.agent("driving");
    expect(bar(app.pane)?.textContent).toBe(BROWSER_COPY.agentDriving);
    expect(within(app.pane).queryByRole("button", { name: BROWSER_COPY.handBack })).toBeNull();
    await app.browser.agent("off");
    expect(bar(app.pane)).toBeNull();
  });

  it("says the agent is paused once the user has the pane, and Hand back gives it back", async () => {
    const app = await openBrowser();
    await app.browser.agent("paused");
    expect(bar(app.pane)?.textContent).toContain(BROWSER_COPY.agentPaused);
    // The live region is the status alone: Hand back is a control beside it.
    expect(within(bar(app.pane) as HTMLElement).queryByRole("button")).toBeNull();
    await app.user.click(within(app.pane).getByRole("button", { name: BROWSER_COPY.handBack }));
    expect(app.browser.handedBack).toEqual([key(app)]);
  });

  it("an agent's page is its own: the dev server coming up doesn't navigate away from it", async () => {
    let up: ((r: { ok: true; url: string }) => void) | undefined;
    const app = await openBrowser({ browserStart: () => new Promise((r) => (up = r)) });
    await app.browser.agent("driving");
    await act(async () => up?.({ ok: true, url: URL }));
    await settled();
    expect(app.browser.log.filter((c) => c.startsWith("navigate:"))).toEqual([]);
  });
});

describe("AC3: the pane's own controls take it from the agent", () => {
  it("the address bar, back, forward and reload each tell the host the user took the pane first", async () => {
    const app = await openBrowser();
    await waitFor(() => expect(app.browser.log).toContain(`navigate:${key(app)}:${URL}`));
    await app.browser.push({ url: URL, canGoBack: true, canGoForward: true });
    const k = key(app);
    const from = app.browser.log.length;
    const address = within(app.pane).getByRole("textbox", { name: BROWSER_COPY.address });
    await app.user.clear(address);
    await app.user.type(address, "localhost:3000{Enter}");
    for (const name of [BROWSER_COPY.back, BROWSER_COPY.forward, BROWSER_COPY.reload])
      await app.user.click(within(app.pane).getByRole("button", { name }));
    expect(app.browser.log.slice(from)).toEqual([
      `navigate:${k}:http://localhost:3000/`,
      `back:${k}`,
      `forward:${k}`,
      `reload:${k}`,
    ]);
    // Each took came just before its step.
    expect(app.browser.took).toEqual([0, 1, 2, 3].map((i) => ({ key: k, at: from + i })));
  });
});

describe("AC3: opening a URL with the pane closed opens it", () => {
  it("opens the project's pane on the story the agent asks for", async () => {
    const app = renderApp({ cards: cards(), cardProof: { [STORY]: { browser: true } } });
    await screen.findByRole("region", { name: "Work list" });
    await app.browser.agentOpen({ dir: "/somewhere/else", id: STORY });
    expect(screen.queryByRole("complementary", { name: BROWSER_COPY.pane(STORY) })).toBeNull();
    await app.browser.agentOpen({ dir: PROJECT.dir, id: STORY });
    const pane = await browserPane();
    expect(within(pane).getByText(`Browser · ${STORY}`)).toBeTruthy();
    await waitFor(() => expect(app.calls).toContain(`browserStart:${PROJECT.dir}:${STORY}`));
  });

  it("leaves a pane already open as it is", async () => {
    const app = await openBrowser();
    await app.browser.agentOpen({ dir: PROJECT.dir, id: "FEAT-2" });
    expect(screen.queryByRole("complementary", { name: BROWSER_COPY.pane("FEAT-2") })).toBeNull();
    expect(screen.getByRole("complementary", { name: BROWSER_COPY.pane(STORY) })).toBe(app.pane);
  });
});

describe("AC2: browser tools are off by default, and switch on per project", () => {
  it("is off by default, and on for the project saves `browserTools: true` for it", async () => {
    expect(DEFAULT_WORK_SETTINGS.browserTools).toBe(false);
    const { user, projectFiles } = renderApp();
    await openSettings(user, WORK);
    const tools = switchFor("Browser tools");
    expect(isOn(tools)).toBe(false);
    await user.click(tools);
    await within(row(tools)).findByText("Overridden");
    expect(isOn(tools)).toBe(true);
    expect(projectFiles.get(PROJECT.dir)).toEqual({ browserTools: true });
  });
});

/** The Dev Lead chat's region, and its Browser tools switch. */
const header = () => screen.getByRole("region", { name: "Dev Lead" });
const toggle = () => within(header()).findByRole("button", { name: CHAT_COPY.browserTools });

describe("AC2: and per chat, from its header", () => {
  it("starts as the project's setting says, and switching it holds for the chat", async () => {
    const app = await startChat({});
    const tools = await toggle();
    expect(tools.getAttribute("aria-pressed")).toBe("false");
    await app.user.click(tools);
    await waitFor(() => expect(tools.getAttribute("aria-pressed")).toBe("true"));
    expect(app.calls).toContain("chat.browserTools:chat-1:true");
    await app.user.click(tools);
    await waitFor(() => expect(tools.getAttribute("aria-pressed")).toBe("false"));
    expect(app.calls).toContain("chat.browserTools:chat-1:false");
  });

  // Re-review of PR #99: a tinted outline alone didn't read as a switch; the state is in its words too.
  it("says in words whether the tools are on, keeping its name", async () => {
    const app = await startChat({});
    const tools = await toggle();
    expect(tools.textContent).toBe(`${CHAT_COPY.browserTools}${CHAT_COPY.switchOff}`);
    await app.user.click(tools);
    await waitFor(() => expect(tools.textContent).toBe(`${CHAT_COPY.browserTools}${CHAT_COPY.switchOn}`));
    expect(tools.getAttribute("aria-pressed")).toBe("true");
  });

  it("is pressed in a project that has them on", async () => {
    await startChat({ browserTools: true });
    expect((await toggle()).getAttribute("aria-pressed")).toBe("true");
  });

  it("says why when the switch fails, and stays as it was", async () => {
    const app = await startChat({ browserToolsError: "The chat has ended." });
    const tools = await toggle();
    await app.user.click(tools);
    expect((await within(header()).findByRole("alert")).textContent).toContain("The chat has ended.");
    expect(tools.getAttribute("aria-pressed")).toBe("false");
  });

  it("is in a story session's header too", async () => {
    const app = await startChat({ cards: storyCards(null) });
    await app.user.click(screen.getByRole("button", { name: "Work" }));
    await screen.findByRole("region", { name: "Work list" });
    await startStory(app);
    await app.user.click(screen.getByRole("button", { name: "Open the session of STORY-5" }));
    const session = (await screen.findByRole("log", { name: "Chat" })).closest("section") as HTMLElement;
    expect(session.getAttribute("data-chat")).not.toBe("chat-1");
    const tools = await within(session).findByRole("button", { name: CHAT_COPY.browserTools });
    expect(tools.getAttribute("aria-pressed")).toBe("false");
  });
});
