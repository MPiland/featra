/** STORY-26: a chat with the Changes pane, and what a user sees in it, shared by its tests. */
import { screen, within } from "@testing-library/react";
import { FOLDER_CHANGES_COPY as COPY } from "@featra/work-format/folder-changes";
import { findCard, PROJECT, renderApp } from "../harness.tsx";
import { BUILT } from "./draft-fixture.ts";

export const pane = () => screen.queryByRole("complementary", { name: "Changes" });
export const findPane = () => findCard("Changes");
export const toggle = () => screen.getByRole("button", { name: "Changes" });
export const files = () =>
  within(screen.getByRole("list", { name: COPY.list }))
    .getAllByRole("button")
    .map((b) => b.textContent);
export const row = (name: string) =>
  within(screen.getByRole("list", { name: COPY.list })).getByRole("button", { name: new RegExp(name) });
export const diff = (path: string) => screen.findByRole("region", { name: COPY.patch(path) });
/** The lines a reader sees: side, number, words. */
export const shownLines = (region: HTMLElement) =>
  [...region.querySelectorAll<HTMLElement>(".diff-line")].map(
    (l) => `${l.dataset.side} ${l.dataset.line} ${l.dataset.kind} ${l.querySelector(".diff-code")?.textContent}`,
  );

export async function chatOpen(host: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp({ cards: { [PROJECT.dir]: BUILT }, ...host });
  await app.chats.bridge.start(PROJECT.dir, "dev-lead");
  await app.user.click(await screen.findByRole("button", { name: /^Dev Lead/ }));
  await screen.findByRole("region", { name: "Dev Lead" });
  return app;
}
