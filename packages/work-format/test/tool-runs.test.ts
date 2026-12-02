/** STORY-81: finished calls of one kind in a row read as one line ("Read 3 files"). */
import { describe, expect, it } from "vitest";
import type { ChatEvent } from "../src/chat-events.ts";
import { foldChat } from "../src/chat-state.ts";
import { foldToolRuns } from "../src/tool-runs.ts";

const read = (id: string, file: string): ChatEvent[] => [
  { type: "tool", id, name: "Read", input: { file_path: file } },
  { type: "tool-result", id, output: "x", isError: false },
];

const shown = (events: ChatEvent[]) =>
  foldToolRuns(foldChat(events).items).map((i) =>
    i.kind === "tools" ? `${i.label} [${i.items.map((t) => t.id).join(",")}]` : i.kind === "tool" ? i.id : i.kind,
  );

describe("foldToolRuns", () => {
  it("folds finished calls of one group in a row into one line that counts them", () => {
    const events = [...read("a", "a.ts"), ...read("b", "b.ts"), ...read("c", "c.ts")];
    expect(shown(events)).toEqual(["Read 3 files [a,b,c]"]);
  });

  it("keeps a lone call, and calls of other groups, as their own rows", () => {
    const events: ChatEvent[] = [
      ...read("a", "a.ts"),
      { type: "tool", id: "g", name: "Grep", input: { pattern: "x" } },
      { type: "tool-result", id: "g", output: "", isError: false },
      ...read("b", "b.ts"),
      ...read("c", "c.ts"),
    ];
    expect(shown(events)).toEqual(["a", "g", "Read 2 files [b,c]"]);
  });

  it("breaks a run at any other item", () => {
    const events: ChatEvent[] = [
      ...read("a", "a.ts"),
      { type: "text", block: "1", delta: "Now the next one." },
      ...read("b", "b.ts"),
    ];
    expect(shown(events)).toEqual(["a", "assistant", "b"]);
  });

  it("never folds a call that failed, waits on the user or hasn't finished", () => {
    const events: ChatEvent[] = [
      ...read("a", "a.ts"),
      { type: "tool", id: "bad", name: "Read", input: { file_path: "b.ts" } },
      { type: "tool-result", id: "bad", output: "no such file", isError: true },
      ...read("c", "c.ts"),
      { type: "tool", id: "open", name: "Read", input: { file_path: "d.ts" } },
      { type: "approval", id: "ask", name: "Edit", input: { file_path: "e.ts" }, forChat: false },
      { type: "tool", id: "ask", name: "Edit", input: { file_path: "e.ts" } },
    ];
    expect(shown(events)).toEqual(["a", "bad", "c", "open", "ask"]);
  });

  it("leaves calls with no group, such as commands, one row each", () => {
    const events: ChatEvent[] = [
      { type: "tool", id: "1", name: "Bash", input: { command: "ls" } },
      { type: "tool-result", id: "1", output: "", isError: false },
      { type: "tool", id: "2", name: "Bash", input: { command: "ls" } },
      { type: "tool-result", id: "2", output: "", isError: false },
    ];
    expect(shown(events)).toEqual(["1", "2"]);
  });
});
