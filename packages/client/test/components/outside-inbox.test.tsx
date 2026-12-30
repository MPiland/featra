/**
 * BUG-94, BUG-100 (the user's side): a story whose PR was merged on GitHub outside Featra is an Inbox item that says
 * what stayed, or what the story waits for, until the user dismisses it. The real App over the fake server; what it
 * says, and when, is the server's to prove (outside-merges-inbox.test.ts).
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OUTSIDE_COPY } from "@featra/work-format/merge-copy";
import { INBOX_COPY } from "../../src/inbox.ts";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";

afterEach(cleanup);

const KIND = OUTSIDE_COPY.kind("STORY-5");
const NOTES = ["The folder STORY-5-open is still there.", "Its branch is still there."];
const ITEM = {
  project: PROJECT.dir,
  story: "STORY-5",
  title: "Open a file",
  since: "2026-12-26T10:00:00Z",
  notes: NOTES,
};

/** The Inbox, opened, with STORY-5's item; its Dismiss fails with `refused`, if given. */
async function opened(refused?: string) {
  const app = renderApp();
  app.chats.inbox.outside([ITEM], refused);
  await app.user.click(within(sidebar()).getByRole("button", { name: /^Inbox/ }));
  const inbox = screen.getByRole("region", { name: INBOX_COPY.title });
  const li = (await within(inbox).findByText(KIND)).closest<HTMLElement>("li.inbox-item")!;
  const dismiss = () => app.user.click(within(li).getByRole("button", { name: OUTSIDE_COPY.dismissLabel("STORY-5") }));
  return { inbox, li, dismiss };
}

it("says each thing that stayed, is counted, and goes on Dismiss", async () => {
  const { inbox, li, dismiss } = await opened();
  expect(within(li).getByText("Open a file")).toBeTruthy();
  expect(within(li).getByText(PROJECT.name)).toBeTruthy();
  expect([...li.querySelectorAll("p")].map((p) => p.textContent)).toEqual(NOTES);
  expect(within(inbox).getByText(INBOX_COPY.count(1))).toBeTruthy();
  expect(within(sidebar()).getByRole("button", { name: /^Inbox/ }).textContent).toContain("1");
  await dismiss();
  await waitFor(() => expect(within(inbox).queryByText(KIND)).toBeNull());
  expect(within(inbox).getByText(INBOX_COPY.empty)).toBeTruthy();
});

it("says why when Dismiss is refused, and keeps the item", async () => {
  const { li, dismiss } = await opened("Featra isn't answering.");
  await dismiss();
  expect((await within(li).findByRole("alert")).textContent).toBe("Featra isn't answering.");
  expect(within(li).getByText(NOTES[0]!)).toBeTruthy();
});

it("says that main reverted a feature, and opens its card (BUG-124)", async () => {
  const kind = OUTSIDE_COPY.reverted("STORY-5", "main", false);
  const app = renderApp();
  app.chats.inbox.outside([{ ...ITEM, kind }]);
  await app.user.click(within(sidebar()).getByRole("button", { name: /^Inbox/ }));
  const inbox = screen.getByRole("region", { name: INBOX_COPY.title });
  expect(await within(inbox).findByText(kind)).toBeTruthy();
  expect(within(inbox).queryByText(KIND)).toBeNull();
  await app.user.click(within(inbox).getByRole("button", { name: OUTSIDE_COPY.openCardOf("STORY-5") }));
  expect(await screen.findByRole("complementary", { name: "STORY-5 card" })).toBeTruthy();
});
