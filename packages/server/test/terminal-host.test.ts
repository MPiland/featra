/** What the desktop host asks of the terminals (STORY-27), as the server reads and answers it. */
import { describe, expect, it } from "vitest";
import { parseHostMessage, parseServerMessage } from "../src/host-messages.ts";
import { createTerminalHost } from "../src/terminal-host.ts";
import type { TerminalNews } from "../src/terminal-messages.ts";
import { createTerminals } from "../src/terminal.ts";

describe("the terminal messages", () => {
  it("are read as sent", () => {
    for (const ask of [
      { type: "terminalOpen", id: 1, dir: "/p", cols: 80, rows: 24 },
      { type: "terminalInput", id: 1, data: "ls\r" },
      { type: "terminalResize", id: 1, cols: 100, rows: 30 },
      { type: "terminalClose", id: 1 },
    ])
      expect(parseHostMessage(ask)).toEqual(ask);
    for (const news of [
      { type: "terminalOutput", id: 1, data: "$ " },
      { type: "terminalExit", id: 1 },
      { type: "terminalExit", id: 1, error: "Not an open project." },
    ])
      expect(parseServerMessage(news)).toEqual(news);
  });

  it("are dropped without a number, a folder, text or a size a terminal can have", () => {
    for (const bad of [
      { type: "terminalOpen", id: "1", dir: "/p", cols: 80, rows: 24 },
      { type: "terminalOpen", id: 1, dir: "", cols: 80, rows: 24 },
      { type: "terminalOpen", id: 1, dir: "/p", cols: 0, rows: 24 },
      { type: "terminalResize", id: 1, cols: 80.5, rows: 24 },
      { type: "terminalResize", id: 1, cols: 80, rows: 65_536 },
      { type: "terminalResize", id: 1, cols: 32_768, rows: 24 },
      { type: "terminalInput", id: 1 },
      { type: "terminalClose" },
    ])
      expect(parseHostMessage(bad)).toBeNull();
    expect(parseServerMessage({ type: "terminalOutput", id: 1 })).toBeNull();
    expect(parseServerMessage({ type: "terminalExit" })).toBeNull();
  });
});

/** What the host hears when it asks for one in `/p`. */
async function answer(open: boolean, load?: () => Promise<never>) {
  const terminals = createTerminals(load && { load });
  return new Promise<TerminalNews>((resolve) => {
    createTerminalHost({ terminals, allowed: { has: () => open }, send: resolve })({
      type: "terminalOpen",
      id: 7,
      dir: "/p",
      cols: 80,
      rows: 24,
    });
  });
}

describe("opening a terminal", () => {
  it("is refused in a folder that isn't an open project", async () => {
    expect(await answer(false)).toEqual({ type: "terminalExit", id: 7, error: "Not an open project." });
  });

  it("says nothing of one that is open already, which would read as its end", async () => {
    const news: TerminalNews[] = [];
    // The first one is still opening: its library never finishes loading.
    const terminals = createTerminals({ load: () => new Promise(() => {}) });
    const host = createTerminalHost({ terminals, allowed: { has: () => true }, send: (told) => news.push(told) });
    const ask = { type: "terminalOpen", id: 7, dir: "/p", cols: 80, rows: 24 } as const;
    host(ask);
    host(ask);
    await new Promise((resolve) => setImmediate(resolve));
    expect(news).toEqual([]);
  });

  it("says why when the terminal library can't load", async () => {
    const news = await answer(true, () => Promise.reject(new Error("No binary for this system.")));
    expect(news).toEqual({ type: "terminalExit", id: 7, error: "No binary for this system." });
  });
});
