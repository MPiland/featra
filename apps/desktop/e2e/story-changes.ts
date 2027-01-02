/** What the journeys of the Changes pane share (STORY-26, STORY-101): its parts, and a story's agent writing files. */
import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { FOLLOWING } from "@featra/work-format/folder-changes";
import { expect, type Page } from "./fixtures.ts";
import { openView } from "./nav.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";

/**
 * For what the pane shows by itself after the folder changed. After a quiet while it waits `FOLLOWING`'s longest time
 * before it reads again, which is all of Playwright's own 5 s; the rest is for that read, on a busy CI machine.
 */
export const FOLLOWED = { timeout: FOLLOWING.ms * FOLLOWING.most + 10_000 };
export const changesPane = (page: Page) => page.getByRole("complementary", { name: "Changes" });
export const changesButton = (page: Page) =>
  page.locator(".chat-head").getByRole("button", { name: "Changes", exact: true });
export const fileRow = (page: Page, name: string) =>
  changesPane(page).getByRole("list", { name: "Changed files" }).getByRole("button", { name });

/** Stop, as a chat has it in its message box and a story's session in its header: shown while the agent works. */
const stop = (page: Page) => page.getByRole("button", { name: /^Stop( STORY-\d+)?$/ });

/** Starts the story of the started FEAT-2, and opens its session once its first turn has ended. */
export async function openStorySession(page: Page, repo: string) {
  await openView(page, "Work");
  await page.getByRole("button", { name: "Shaping", exact: true }).click();
  const row = page.getByRole("row", { name: /Draft a feature/ });
  await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
  const { id, folder } = await awaitStoryWorktree(repo, "draft-a-feature");
  await row.getByRole("button", { name: `Open the session of ${id}` }).click();
  await expect(page.getByRole("log", { name: "Chat" })).toContainText(`You are working on ${id}`);
  await expect(stop(page)).toHaveCount(0);
  return { id, folder };
}

/**
 * The story's agent writes the file `path` in its `folder`, and its turn ends, while its session is open. The session
 * has no message box (ADR 0026): the Dev Lead sends the agent `order`, as soon as it is in the file `orders`
 * (fake-agent-changes.mjs). Each step is waited for where it shows: the order in the story's chat, the file on disk,
 * then the reply and the turn's end.
 */
export async function agentWrites(
  page: Page,
  { orders, folder }: { orders: string; folder: string },
  order: string,
  path: string,
) {
  const written = () => readFile(join(folder, path), "utf8").catch(() => null);
  const log = page.getByRole("log", { name: "Chat" });
  const asked = log.getByText(order);
  const replies = log.getByText(`Wrote ${path}.`);
  const [asks, before, was] = [await asked.count(), await replies.count(), await written()];
  await appendFile(orders, `${order}\n`);
  await expect.poll(() => asked.count(), { message: `"${order}", in the story's chat` }).toBeGreaterThan(asks);
  await expect.poll(written, { message: `${path}, written by the agent` }).not.toBe(was);
  await expect.poll(() => replies.count()).toBeGreaterThan(before);
  await expect(stop(page)).toHaveCount(0);
}
