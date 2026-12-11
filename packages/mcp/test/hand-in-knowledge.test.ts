/**
 * STORY-97 (the MCP side): `hand_in_knowledge` through the real Featra MCP process over stdio, into the real Featra
 * services on a real git repository with a started feature (story-session-fixture.ts). Only the platform is faked.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { describe, expect, it } from "vitest";
import { HAND_IN_MESSAGES, HAND_IN_TOOL, handInOf, parseCard, type CardView } from "@featra/work-format";
import { isError, storySession, text, update } from "./story-session-fixture.ts";

const s = storySession();
const { agent, call, cardFile } = s;

// STORY-97: the hand-in goes the same way, through the same rules. The project keeps the default, Propose edits.
const handIn = async (client: Client, args: Record<string, unknown>) =>
  client.callTool({ name: HAND_IN_TOOL, arguments: args });

describe("hand_in_knowledge through the Featra MCP", () => {
  it("keeps a story session's changes on its card for review, and writes no knowledge file", async () => {
    const r = await handIn(await agent(s.nine), {
      changes: [{ kind: "note", topic: "Unit suites", note: "Run them one at a time." }],
    });
    expect(text(r)).toBe("Kept 1 change(s) on STORY-9 for the user to review; nothing written yet.");
    expect(handInOf(parseCard(await cardFile()))?.pending.map((c) => c.change)).toEqual([
      { kind: "note", topic: "Unit suites", note: "Run them one at a time." },
    ]);
    await expect(readFile(join(s.worktree, "NOTES.md"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses CLAUDE.md, and another card", async () => {
    const client = await agent(s.nine);
    const instructions = await handIn(client, { changes: [{ kind: "remove", file: "CLAUDE.md", entry: "x" }] });
    expect(isError(instructions)).toBe(true);
    expect(text(instructions)).toBe(`Not handed in. ${HAND_IN_MESSAGES.file(1)}`);
    const other = await handIn(client, { card: "STORY-10", changes: [] });
    expect(text(other)).toBe("Not handed in. A story session can update only its own card, STORY-9.");
  });

  it("under Edit, writes them on the story's branch, and its Accept view lists them once it waits for acceptance", async () => {
    const config = join(s.project, ".featra", "config.yaml");
    const before = await readFile(config, "utf8");
    await writeFile(config, `${before}knowledge: edit\n`);
    try {
      const listed = (await call("chat.list", { dir: s.project })) as {
        chats: { id: string; story?: { id: string } }[];
      };
      const ten = await agent(listed.chats.find((c) => c.story?.id === "STORY-10")?.id ?? "");
      const changes = [
        { kind: "note", topic: "Unit suites", note: "Run them one at a time." },
        { kind: "term", term: "Hand-in", definition: "What a story's session learned, handed in when it finishes." },
        { kind: "decision", decision: "Keep hand-ins on the card", why: "They travel with it.", rejected: [] },
      ];
      const handed = await handIn(ten, { changes });
      expect(text(handed)).toBe(
        "Wrote 3 change(s) for STORY-10 to NOTES.md, CONTEXT.md, decisions.md. Not committed: commit them and the card with your work.",
      );
      const tree = join(s.project, ".claude", "worktrees", "STORY-10-spawn-ten");
      expect(await readFile(join(tree, "NOTES.md"), "utf8")).toContain("- **Unit suites** — Run them one at a time.");
      // Handed in again, each change is left out, and the result names them (STORY-97 review).
      expect(text(await handIn(ten, { changes }))).toBe(
        `Nothing to write for STORY-10. Already logged, so left out: "Unit suites", "Hand-in", "Keep hand-ins on the card".`,
      );
      expect(isError(await update(ten, { stage: "Acceptance", note: "Handed in." }))).toBe(false);
      const view = (await call("card.watch", { dir: s.project, id: "STORY-10" })) as CardView;
      expect(view.awaiting).toBe(true);
      expect(view.knowledge?.map((g) => g.file)).toEqual(["CONTEXT.md", "decisions.md", "NOTES.md"]);
    } finally {
      await writeFile(config, before);
    }
  });
});
