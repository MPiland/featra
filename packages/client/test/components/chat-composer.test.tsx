/**
 * STORY-22 in the chat view, through the real App: the composer changes role, model, effort and mode (AC1), and the
 * context meter shows tokens used of the window as the agent reports usage (AC2). The host's server is faked
 * (chat-server.ts); what a change does to the next turn, and where the numbers come from, is proved in packages/server.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { meterText } from "@featra/work-format/chat-controls";
import { FULL_ACCESS_WARNING } from "@featra/work-format/modes";
import { BUILT_IN_ROLES } from "@featra/work-format/roles";
import { CHAT_COPY } from "../../src/chats.ts";
import { labelOf } from "../../src/components/chat/composer-menus.ts";
import { CLAUDE_CONTROLS } from "../chat-server.ts";
import { renderApp } from "../harness.tsx";

afterEach(cleanup);

async function chatting(opts: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp(opts);
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  const chat = await screen.findByRole("region", { name: "Developer" });
  await within(chat).findByRole("button", { name: /^Model:/ });
  return { ...app, chat };
}

/**
 * Opens the named menu under the composer's box and picks a choice (STORY-82: menus, not dropdowns; the effort levels
 * are in the model menu).
 */
async function pick(user: ReturnType<typeof renderApp>["user"], chat: HTMLElement, name: string, option: string) {
  await user.click(within(chat).getByRole("button", { name: new RegExp(`^${name}:`) }));
  await user.click(within(chat).getByRole("menuitemradio", { name: option }));
}

describe("AC1: role, model, effort and mode change from the composer", () => {
  it("shows what the chat runs with, under the labels the provider gave its choices", async () => {
    const { chat } = await chatting();
    const dev = BUILT_IN_ROLES.find((r) => r.id === "developer")!;
    expect(within(chat).getByRole("button", { name: `Role: ${dev.name}` })).toBeTruthy();
    const text = `${labelOf(CLAUDE_CONTROLS.models, dev.model)} · ${labelOf(CLAUDE_CONTROLS.efforts, dev.effort)}`;
    expect(within(chat).getByRole("button", { name: `Model: ${text}` })).toBeTruthy();
    expect(within(chat).getByRole("button", { name: "Mode: Ask" })).toBeTruthy();
    expect(chat.querySelector(".chat-meta")?.textContent).toBe(`${text} · Ask`);
  });

  it("sends a change to the server, shows the setting it answers, and the header follows", async () => {
    const { chat, user, calls } = await chatting();
    await pick(user, chat, "Model", "Opus");
    await pick(user, chat, "Model", "Low");
    await pick(user, chat, "Mode", "Plan");
    expect(calls.filter((c) => c.startsWith("chat.configure"))).toEqual([
      'chat.configure:chat-1:{"model":"opus"}',
      'chat.configure:chat-1:{"effort":"low"}',
      'chat.configure:chat-1:{"mode":"plan"}',
    ]);
    expect(within(chat).getByRole("button", { name: "Model: Opus · Low" })).toBeTruthy();
    expect(within(chat).getByRole("button", { name: "Mode: Plan" })).toBeTruthy();
    expect(chat.querySelector(".chat-meta")?.textContent).toBe("Opus · Low · Plan");
  });

  it("changes the role to another of the same agent, and relabels the chat", async () => {
    const { chat, user, calls } = await chatting();
    await pick(user, chat, "Role", "QA");
    expect(calls).toContain('chat.configure:chat-1:{"role":"qa"}');
    expect(await screen.findByRole("region", { name: "QA" })).toBeTruthy();
  });

  it("marks a full-access mode in the picker, and the composer warns once the chat is in it", async () => {
    const { chat, user } = await chatting();
    await pick(user, chat, "Mode", "Bypass permissions (full access)");
    expect(within(chat).getByRole("status").textContent).toContain(FULL_ACCESS_WARNING);
    await pick(user, chat, "Mode", "Ask");
    expect(within(chat).queryByRole("status")).toBeNull();
  });

  it("says why a change wasn't taken, and keeps the setting as it was", async () => {
    const { chat, user } = await chatting({ configureError: "The agent doesn't offer that." });
    await pick(user, chat, "Model", "Opus");
    expect((await within(chat).findByRole("alert")).textContent).toBe("The agent doesn't offer that.");
    expect(within(chat).getByRole("button", { name: /^Model: / }).textContent).not.toContain("Opus");
  });
});

describe("AC2: the context meter shows tokens used of the model's window", () => {
  it("is hidden until the agent reports usage", async () => {
    const { chat } = await chatting();
    expect(within(chat).queryByText(new RegExp(`^${CHAT_COPY.context}:`))).toBeNull();
  });

  it("shows used of the window with a bar, and updates after each turn", async () => {
    const { chat, chats } = await chatting();
    chats.emit("chat-1", { type: "usage", used: 12_345, window: 200_000 });
    expect(
      within(chat).getByText(`${CHAT_COPY.context}: ${meterText({ used: 12_345, window: 200_000 })}`),
    ).toBeTruthy();
    expect(within(chat).getByRole("meter", { name: CHAT_COPY.context }).getAttribute("aria-valuenow")).toBe("6");
    chats.emit("chat-1", { type: "usage", used: 50_000, window: 200_000 });
    expect(within(chat).getByText("Context: 50k / 200k tokens")).toBeTruthy();
    expect(within(chat).getByRole("meter", { name: CHAT_COPY.context }).getAttribute("aria-valuenow")).toBe("25");
  });

  it("shows only the tokens, and no bar, when the provider gave no window", async () => {
    const { chat, chats } = await chatting();
    chats.emit("chat-1", { type: "usage", used: 12_345, window: null });
    expect(within(chat).getByText("Context: 12.3k tokens")).toBeTruthy();
    expect(within(chat).queryByRole("meter")).toBeNull();
  });
});
