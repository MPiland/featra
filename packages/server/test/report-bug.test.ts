/**
 * STORY-13 AC1 and AC3 through the server's two sockets: the Dev Lead's `report_bug` puts the bug and Featra's
 * proposed place in front of the user in its chat; the user keeps or changes the place and Creates, or Cancels. Work's
 * New bug asks the window socket for the proposal, then files it. Real services, sockets, git and cards; only the
 * Agent SDK and the clock are faked.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUG_COPY,
  parseCard,
  CHAT_MESSAGES,
  REPORT_BUG_MESSAGES,
  REPORT_BUG_TOOL,
  type BugPlacements,
  type ChatEvent,
} from "@featra/work-format";
import { AGENT_MESSAGES, createAgentBridge } from "../src/agent-bridge.ts";
import { bugSubject } from "../src/bug-request.ts";
import { createLogWriter } from "../src/log-writer.ts";
import { halfRegister } from "./half-registered.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
beforeAll(async () => {
  w = await storyWorld();
});
afterAll(() => w.close());

const CARDS = join(".featra", "cards");
const bugsOnMain = () =>
  readdirSync(join(w.dir, CARDS))
    .filter((n) => n.startsWith("BUG-"))
    .toSorted();
const approvals = (events: ChatEvent[]) =>
  events.filter((e): e is Extract<ChatEvent, { type: "approval" }> => e.type === "approval");
/** Whether a Dev Lead's run has heard a notice line containing `text`. */
const heard = (text: string) => w.claude.runs.some((r) => r.heard.some((h) => h.includes(text)));

describe("report_bug (AC1, AC3)", () => {
  it("asks the user with the proposed place, and Create with another place files it there", async () => {
    const lead = await w.devLead();
    const asked = await lead.agent.ask("bug.report", {
      title: "Spawn hangs",
      description: "Spawning six never returns.",
      cause: "story-6",
    });
    expect(asked).toMatchObject({ ok: true, result: { asked: true } });
    await w.until(() => approvals(lead.events()).length === 1);
    const [card] = approvals(lead.events());
    expect(card).toMatchObject({ name: REPORT_BUG_TOOL, subject: bugSubject("Spawn hangs") });
    expect(card).not.toHaveProperty("story");
    const input = card!.input as BugPlacements & { title: string; cause: string };
    expect(input).toMatchObject({ title: "Spawn hangs", cause: "STORY-6", proposed: "feature:FEAT-2" });
    expect(input.choices.map((c) => c.key)).toEqual(["feature:FEAT-2", "project"]);
    // Nothing is written until Create.
    expect(bugsOnMain()).toEqual([]);

    const answered = await w.window.ask("chat.approve", {
      id: lead.id,
      tool: card!.id,
      choice: "allow",
      option: "project",
    });
    expect(answered).toMatchObject({ ok: true });
    await w.until(() => bugsOnMain().length === 1);
    expect(bugsOnMain()).toEqual(["BUG-1-spawn-hangs.md"]);
    await w.until(() => heard(`${bugSubject("Spawn hangs")} filed: BUG-1 on the project bug list.`));
  });

  it("refuses a place that wasn't offered, and keeps the card waiting", async () => {
    const lead = await w.devLead();
    await lead.agent.ask("bug.report", { title: "Odd place" });
    await w.until(() => approvals(lead.events()).length === 1);
    const [card] = approvals(lead.events());
    const answered = await w.window.ask("chat.approve", {
      id: lead.id,
      tool: card!.id,
      choice: "allow",
      option: "feature:FEAT-404",
    });
    expect(answered).toMatchObject({ ok: false, error: CHAT_MESSAGES.badOption });
    // Cancel then ends it, and nothing was filed.
    const before = bugsOnMain();
    expect(await w.window.ask("chat.approve", { id: lead.id, tool: card!.id, choice: "deny" })).toMatchObject({
      ok: true,
    });
    await w.until(() => heard(`${bugSubject("Odd place")} declined`));
    expect(bugsOnMain()).toEqual(before);
  });

  it("tells the Dev Lead to leave the project as it is when it can't be read by Create (BUG-115)", async () => {
    const own = await storyWorld({ watched: true });
    try {
      const lead = await own.devLead();
      await lead.agent.ask("bug.report", { title: "Unread bug" });
      await own.until(() => approvals(lead.events()).length === 1);
      const [card] = approvals(lead.events());
      await halfRegister(own.repo);
      await own.window.ask("chat.approve", { id: lead.id, tool: card!.id, choice: "allow" });
      const told = () => own.claude.runs.flatMap((r) => r.heard).find((h) => h.includes(bugSubject("Unread bug")));
      await own.until(() => told() !== undefined);
      expect(told()).toMatch(/not filed: Can't read the project's cards\. Git couldn't do its part\. It said: /);
      expect(told()).toContain("Don't delete or repair it. Tell the user.");
    } finally {
      await own.close();
    }
  });

  it("files nothing when the proposed feature is Done by Create, and tells the Dev Lead why (review 3)", async () => {
    // A world of its own: FEAT-2 goes Done here, which the other tests rely on not happening.
    const own = await storyWorld();
    try {
      const lead = await own.devLead();
      await lead.agent.ask("bug.report", { title: "Late bug", cause: "STORY-6" });
      await own.until(() => approvals(lead.events()).length === 1);
      const [card] = approvals(lead.events());
      expect(card!.input).toMatchObject({ proposed: "feature:FEAT-2" });
      const branch = "feature/2-delegation";
      const path = ".featra/cards/FEAT-2-card.md";
      const feature = parseCard(own.repo.git(own.dir, "show", `${branch}:${path}`));
      await own.repo.commitOn(branch, (tree) => own.repo.write(tree, { ...feature, status: "done" }), "FEAT-2 done");
      const tips = own.repo.git(own.dir, "for-each-ref", "--format=%(objectname)", "refs/heads");
      // Create, keeping the proposal.
      expect(await own.window.ask("chat.approve", { id: lead.id, tool: card!.id, choice: "allow" })).toMatchObject({
        ok: true,
      });
      const why = REPORT_BUG_MESSAGES.placeGone("feature:FEAT-2");
      await own.until(() =>
        own.claude.runs.some((r) => r.heard.some((h) => h.includes(`${bugSubject("Late bug")} not filed: ${why}`))),
      );
      expect(own.repo.git(own.dir, "for-each-ref", "--format=%(objectname)", "refs/heads")).toBe(tips);
      expect(own.repo.git(own.dir, "status", "--porcelain")).toBe("");
    } finally {
      await own.close();
    }
  });

  it("refuses a report without a title, or with a cause that isn't a card", async () => {
    const lead = await w.devLead();
    expect(await lead.agent.ask("bug.report", { description: "x" })).toMatchObject({
      ok: false,
      error: REPORT_BUG_MESSAGES.badTitle,
    });
    expect(await lead.agent.ask("bug.report", { title: "T", cause: "STORY-404" })).toMatchObject({
      ok: false,
      error: REPORT_BUG_MESSAGES.unknownCause("STORY-404"),
    });
  });
});

describe("New bug in Work (AC1, AC3)", () => {
  it("proposes a place for the cause, and files at the place the user confirmed", async () => {
    const proposed = await w.window.ask("bug.propose", { dir: w.dir, cause: "FEAT-2" });
    expect(proposed).toMatchObject({ ok: true, result: { proposed: "feature:FEAT-2" } });
    expect((proposed.result as BugPlacements).choices).toContainEqual({ key: "project", label: BUG_COPY.project });
    const filed = await w.window.ask("bug.file", {
      dir: w.dir,
      title: "Lost focus",
      description: "",
      cause: "FEAT-2",
      placement: "feature:FEAT-2",
    });
    expect(filed).toMatchObject({ ok: true, result: { kind: "card" } });
    const id = (filed.result as { id: string }).id;
    const card = w.repo.git(w.dir, "ls-tree", "--name-only", `feature/2-delegation:.featra/cards`);
    expect(card.split("\n")).toContain(`${id}-lost-focus.md`);
  });

  it("refuses a title too long, before anything is written", async () => {
    const before = bugsOnMain();
    const filed = await w.window.ask("bug.file", {
      dir: w.dir,
      title: "x".repeat(121),
      description: "",
      cause: null,
      placement: "project",
    });
    expect(filed).toMatchObject({ ok: false, error: REPORT_BUG_MESSAGES.longTitle });
    expect(bugsOnMain()).toEqual(before);
  });
});

describe("bug.report on the agent bridge", () => {
  const writer = createLogWriter({ fs: { read: async () => null, write: async () => {} }, now: () => new Date() });
  const bridge = createAgentBridge({
    entry: null,
    enabled: async () => true,
    knowledge: async () => "propose",
    chats: {
      info: (id) => (id === "lead" ? { dir: "/p", session: "Dev Lead" } : { dir: "/p", session: "Story", story: true }),
      report: () => {},
      retitle: () => {},
    },
    writer,
  });

  it("is refused to a story session, which tells the Dev Lead instead", async () => {
    await expect(bridge.call("story", "bug.report", { title: "T" })).rejects.toThrow(AGENT_MESSAGES.sessionBug);
  });

  it("says so when the server can't file bugs", async () => {
    await expect(bridge.call("lead", "bug.report", { title: "T" })).rejects.toThrow(AGENT_MESSAGES.noBug);
  });
});
