/**
 * STORY-10 (the MCP side): `update_card` through the real Featra MCP process over stdio, into the real Featra services
 * on a real git repository with a started feature (story-session-fixture.ts). Only the platform is faked: the Agent
 * SDK and the clock. The host is a story session's own MCP process, as it is when the agent runs.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, parseCard } from "@featra/work-format";
import { TOOLS } from "../src/index.ts";
import { git, isError, storySession, text, update } from "./story-session-fixture.ts";

const FOLDER = ".featra/evidence/FEAT-1/STORY-9/";
const s = storySession();
const { agent, call, cardFile } = s;

describe("update_card through the Featra MCP", () => {
  it("is listed with a description that teaches the stages, the claim, the limits and the evidence folder", async () => {
    const { tools } = await (await agent(s.nine)).listTools();
    const tool = tools.find((t) => t.name === "update_card");
    expect(tool?.description).toBe(TOOLS.find((t) => t.name === "update_card")?.description);
    expect(tool?.inputSchema.required ?? []).toEqual([]);
    for (const taught of [
      "Reported",
      "the stage before Done",
      "Done",
      "A tick never unticks",
      "story or a bug",
      "300 characters",
      "40 ticks",
      "case and spacing don't matter",
      ".featra/evidence/<FEAT-N>/<STORY-M>/",
      "1 MB",
      "Dev Lead",
      "commit",
    ]) {
      expect(tool?.description).toContain(taught);
    }
  });

  it("takes a page for each criterion, which Featra captures on the move to review (STORY-25)", async () => {
    const { tools } = await (await agent(s.nine)).listTools();
    const tool = tools.find((t) => t.name === "update_card");
    const criteria = (tool?.inputSchema.properties ?? {}) as Record<string, { items?: { properties?: object } }>;
    const items = criteria.criteria?.items;
    expect(items?.properties).toHaveProperty("page", expect.objectContaining({ type: "string" }));
    expect(tool?.description).toContain("/settings");
    expect(tool?.description).toContain("page");
  });

  it("updates the story session's own card in its worktree, and says what changed: Reported, not committed", async () => {
    await mkdir(join(s.worktree, ...FOLDER.split("/")), { recursive: true });
    await writeFile(join(s.worktree, ...FOLDER.split("/"), "report.png"), "png");
    const result = await update(await agent(s.nine), {
      stage: "In Review",
      tasks: ["report it"],
      addTasks: ["Show it"],
      criteria: [{ criterion: "It reports", evidence: `${FOLDER}report.png` }],
      note: "Done.",
    });
    expect(isError(result)).toBe(false);
    expect(text(result)).toBe(
      "Updated STORY-9: moved to In Review, ticked 1 task, added 1 task, ticked 1 criterion, linked 1 evidence file, added a note. Reported, not committed: commit the card and its evidence with your work.",
    );
    const card = parseCard(await cardFile());
    expect(card.status).toBe("In Review");
    expect(card.acs[0]).toMatchObject({ done: true, evidence: `${FOLDER}report.png` });
    expect(card.history.at(-1)).toMatchObject({ field: "report", by: `session:${s.nine}` });
    expect(evidenceState(card)).toMatchObject({ reported: true, accepted: false });
    expect(parseCard(await readFile(join(s.project, ".featra", "cards", "STORY-9-card.md"), "utf8")).status).toBe(
      "New",
    );
    expect(git(s.worktree, "log", "--format=%s", "-1")).not.toContain("STORY-9");
  });

  it("says when there was nothing to change", async () => {
    expect(text(await update(await agent(s.nine), { tasks: ["Report it"] }))).toBe("Nothing to change on STORY-9.");
  });

  it("tells the agent why in one sentence when it is refused, and writes nothing", async () => {
    const client = await agent(s.nine);
    const before = await cardFile();
    const refused = async (args: Record<string, unknown>) => {
      const r = await update(client, args);
      expect(isError(r)).toBe(true);
      return text(r);
    };
    expect(await refused({ stage: "Done" })).toBe(
      "Not updated. Only the user moves STORY-9 to Done, once it is verified and accepted; move it to Acceptance.",
    );
    expect(await refused({ card: "STORY-10", note: "x" })).toBe(
      "Not updated. A story session can update only its own card, STORY-9.",
    );
    expect(await refused({ criteria: [{ criterion: "It reports", evidence: "docs/a.png" }] })).toContain(
      `Not updated. Evidence goes in ${FOLDER}`,
    );
    expect(await refused({})).toBe("Not updated. Say what to update: stage, tasks, addTasks, criteria or note.");
    expect(await cardFile()).toBe(before);
  });

  // Spec correction (Dev Lead, 2026-11-11): the Dev Lead scope is the drafting chat AND the chat the story session
  // nests under, so the Dev Lead that spawned STORY-9 may update it. This replaces "refuses any other chat: this Dev
  // Lead did not draft the feature".
  it("lets the Dev Lead that spawned the story session update its card", async () => {
    const r = await update(await agent(s.lead), { card: "STORY-9", note: "From the Dev Lead." });
    expect(isError(r)).toBe(false);
    expect(parseCard(await cardFile()).notes).toContain("From the Dev Lead.");
  });

  it("refuses a chat that neither spawned the session nor drafted the feature", async () => {
    const stranger = ((await call("chat.start", { dir: s.project, role: "dev-lead" })) as { id: string }).id;
    const r = await update(await agent(stranger), { card: "STORY-9", note: "Mine?" });
    expect(isError(r)).toBe(true);
    expect(text(r)).toBe(
      "Not updated. STORY-9 isn't yours to update: only its own story session and its feature's Dev Lead can.",
    );
    expect(parseCard(await cardFile()).notes).not.toContain("Mine?");
  });
});
