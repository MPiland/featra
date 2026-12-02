import { screen, within } from "@testing-library/react";
import type { ChatEvent } from "@featra/work-format";
import { CHAT_COPY } from "../../src/chats.ts";
import { renderApp } from "../harness.tsx";

/** An approval for `npm test`, as a chat's agent asks it (STORY-7). */
const BASH = { command: "npm test" };
export const call: ChatEvent = { type: "tool", id: "t1", name: "Bash", input: BASH };
export const approval: ChatEvent = { type: "approval", id: "t1", name: "Bash", input: BASH, forChat: true };

/** A Developer chat named "test it", started through the UI. */
export async function started(opts: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp(opts);
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  await screen.findByRole("region", { name: "Developer" });
  await app.user.type(screen.getByRole("textbox", { name: CHAT_COPY.composer }), "test it{Enter}");
  return app;
}
