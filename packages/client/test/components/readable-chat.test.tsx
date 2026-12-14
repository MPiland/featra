/**
 * STORY-77 AC3, AC4, AC5: an agent's reply shows as formatted text, a story's opening brief is collapsed to its title,
 * and the transcript sits in one reading column. The real App over the fake chat host (chat-server.ts).
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { storyFirstMessage } from "@featra/work-format";
import { CHAT_COPY } from "../../src/chats.ts";
import { renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const log = () => screen.getByRole("log", { name: CHAT_COPY.transcript });

/** Opens a Developer chat, and its agent replies with `reply`. */
async function replied(reply: string) {
  const app = renderApp();
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  await screen.findByRole("region", { name: "Developer" });
  app.chats.emit("chat-1", { type: "user", text: "Go" }, { type: "text", block: "m1:0", delta: reply });
  await within(log()).findByText("Go");
  return app;
}

const REPLY = [
  "## Plan",
  "",
  "Some **bold** and `pnpm test` here.",
  "",
  "- first",
  "- second",
  "",
  "1. one",
  "",
  "```ts",
  "const a = 1;",
  "```",
  "",
  "| Name | Value |",
  "| ---- | ----- |",
  "| a    | 1     |",
  "",
  "See [the PR](https://github.com/acme/app/pull/7).",
].join("\n");

describe("AC4: an agent's reply renders its markdown", () => {
  it("shows headings, lists, code blocks, inline code and tables, with no markdown symbols", async () => {
    await replied(REPLY);
    const chat = log();
    expect(within(chat).getByRole("heading", { level: 4, name: "Plan" })).toBeTruthy();
    expect(within(chat).getByText("bold").tagName).toBe("STRONG");
    expect(within(chat).getByText("pnpm test").tagName).toBe("CODE");
    const lists = within(chat).getAllByRole("list");
    expect(lists.map((l) => l.tagName)).toEqual(["UL", "OL"]);
    expect(
      within(lists[0]!)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["first", "second"]);
    expect(chat.querySelector("pre code")?.textContent).toBe("const a = 1;\n");
    const table = within(chat).getByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["Name", "Value"]);
    expect(
      within(table)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["a", "1"]);
    const reply = chat.querySelector(".chat-msg.agent")!.textContent;
    for (const symbol of ["##", "**", "`", "```", "| ---", "]("]) expect(reply).not.toContain(symbol);
  });

  it("sets its headings under the page's own: # is an h3, and the levels below stop at h6", async () => {
    await replied(["# One", "## Two", "### Three", "#### Four", "##### Five", "###### Six"].join("\n\n"));
    const levels = [...log().querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => `${h.tagName} ${h.textContent}`);
    expect(levels).toEqual(["H3 One", "H4 Two", "H5 Three", "H6 Four", "H6 Five", "H6 Six"]);
  });

  it("opens an https link in the OS browser, not in the app", async () => {
    const app = await replied(REPLY);
    const link = within(log()).getByRole("link", { name: "the PR" });
    await app.user.click(link);
    expect(app.calls).toContain("openExternal:https://github.com/acme/app/pull/7");
  });

  it("shows any other link as its text, with nothing to follow", async () => {
    const app = await replied(
      "Run [this](javascript:alert(1)) or [that](file:///etc/passwd) or [http](http://x.test).",
    );
    expect(within(log()).queryAllByRole("link")).toEqual([]);
    expect(log().textContent).toContain("Run this or that or http.");
    expect(app.calls.filter((c) => c.startsWith("openExternal:"))).toEqual([]);
  });

  it("never renders raw HTML or fetches an image", async () => {
    await replied(
      '<img src="https://x.test/a.png" onerror="alert(1)"><script>alert(1)</script>\n\n![a chart](https://x.test/b.png)',
    );
    const chat = log();
    expect(chat.querySelector("img, script")).toBeNull();
    expect(chat.textContent).toContain("a chart");
  });

  it("keeps a single tilde as written, so a path such as RUNNER~1 isn't struck through", async () => {
    await replied("Look in C:\\Users\\RUNNER~1\\AppData~2 and ~~this~~.");
    const chat = log();
    expect(chat.textContent).toContain("RUNNER~1\\AppData~2");
    expect([...chat.querySelectorAll("del")].map((d) => d.textContent)).toEqual(["this"]);
  });

  it("leaves the user's own message as typed", async () => {
    await replied("ok");
    expect(log().querySelector(".chat-msg.user")?.textContent).toBe("Go");
  });
});

describe("AC5: a story's opening brief is collapsed to its title", () => {
  const card = {
    ...cardOf({ id: "STORY-9", type: "story", status: "In Progress", title: "Say hi" }),
    description: "Do it.",
  };
  const brief = storyFirstMessage({
    card,
    branch: "featra/story-9",
    worktree: "/w/STORY-9",
    brief: "Mind the paths.",
    knowledge: "propose",
  });

  it("shows the story's id and title, and the full brief one click away", async () => {
    const app = await replied("ok");
    app.chats.emit("chat-1", { type: "turn-end", outcome: "done" }, { type: "user", text: brief });
    const summary = await within(log()).findByText(CHAT_COPY.brief("STORY-9", "Say hi"));
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    expect(within(log()).queryAllByText(brief, { normalizer: (s) => s })).toHaveLength(1);
    await app.user.click(summary);
    expect(details.open).toBe(true);
    const text = details.querySelector(".chat-brief-text")!;
    expect(text.textContent).toBe(brief);
    expect(text.textContent).toContain("Mind the paths.");
  });

  it("is only the message Featra opens a story with", async () => {
    const app = await replied("ok");
    app.chats.emit("chat-1", { type: "turn-end", outcome: "done" }, { type: "user", text: `Quoting:\n${brief}` });
    await within(log()).findByText(/^Quoting:/);
    expect(log().querySelector("details.chat-brief")).toBeNull();
  });
});

describe("AC3: the transcript sits in one reading column", () => {
  it("holds every message, the user's and the agent's, in the one column", async () => {
    await replied("ok");
    const columns = log().querySelectorAll(":scope > .chat-column");
    expect(columns).toHaveLength(1);
    const messages = [...log().querySelectorAll(".chat-msg")];
    expect(messages.map((m) => m.className)).toEqual(["chat-msg user", "chat-msg agent md"]);
    for (const m of messages) expect(m.parentElement).toBe(columns[0]);
  });
});
