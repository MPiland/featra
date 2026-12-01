/**
 * STORY-80 AC2: the Inbox is a page with a header, readable rows and an empty state that says what will show up there.
 * The real App; the host's server is faked (chat-server.ts, inbox-server.ts), its clock moved by hand.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { INBOX_COPY } from "../../src/inbox.ts";
import { renderApp, sidebar } from "../harness.tsx";
import { approval, call, started } from "./inbox-helpers.tsx";

afterEach(cleanup);

const WAIT = 10 * 60_000;
const page = () => screen.getByRole("region", { name: INBOX_COPY.title });
const header = () => page().querySelector<HTMLElement>(".page-header")!;

describe("AC2: the Inbox has a header, readable rows and an empty state", () => {
  it("says nothing is waiting and what will show up there, under its header, while empty", async () => {
    const { user } = renderApp();
    await user.click(within(sidebar()).getByRole("button", { name: "Inbox" }));
    expect(within(header()).getByRole("heading", { level: 2, name: INBOX_COPY.title })).toBeTruthy();
    expect(header().querySelector(".page-description")).toBeNull();
    const empty = page().querySelector<HTMLElement>(".inbox-empty")!;
    expect(within(empty).getByText(INBOX_COPY.empty)).toBeTruthy();
    expect(within(empty).getByText(INBOX_COPY.emptyHelp).textContent).toBe(
      "Questions and approvals from your agents show up here.",
    );
    expect(within(page()).queryByRole("region", { name: INBOX_COPY.list })).toBeNull();
  });

  it("counts what is waiting in its header and lists each as its own row, with no empty state", async () => {
    const app = await started({ chatCards: { developer: "STORY-9" } });
    app.chats.emit("chat-1", call, approval);
    app.chats.inbox.advance(WAIT);
    await app.user.click(within(sidebar()).getByRole("button", { name: /^Inbox/ }));
    const list = await within(page()).findByRole("region", { name: INBOX_COPY.list });
    expect(header().querySelector(".page-description")!.textContent).toBe(INBOX_COPY.count(1));
    expect(INBOX_COPY.count(1)).toBe("1 waiting");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.classList.contains("inbox-item")).toBe(true);
    expect(within(rows[0]!).getByText("STORY-9")).toBeTruthy();
    expect(page().querySelector(".inbox-empty")).toBeNull();
  });
});
