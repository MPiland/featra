/**
 * BUG-115: while a worktree's registration stays half made, no scan can read the project, and every action on a card is
 * refused with the scan's own error, never as a card that is gone. Stop still ends the turn that runs. The real services,
 * sockets and git, on a watched project whose first scan worked; only the Agent SDK and the clock are faked.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STOP_MESSAGES } from "@featra/work-format";
import { sdk } from "./fake-query.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { clockNow, storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";
import type { SocketFrame } from "./ws-frames.ts";

const LEAVE_IT = ". Don't delete or repair it. Tell the user.";

/** `answer` is refused in the scan's own words, after `first` when given, and an agent is told to leave it as it is. */
function expectUnread(answer: SocketFrame, byAgent = false, first = "") {
  const said = String(answer.error);
  expect(said.slice(0, first.length)).toBe(first);
  const rest = said.slice(first.length).trimStart();
  expect(rest).toMatch(/^Can't read the project's cards\. Git couldn't do its part\. It said: /);
  expect(rest).toMatch(HALF_THERE);
  expect(rest.split(LEAVE_IT).length - 1).toBe(byAgent ? 1 : 0);
  expect(rest.endsWith(LEAVE_IT)).toBe(byAgent);
}

describe("an action on a card of a project that can't be read", () => {
  let w: StoryWorld;
  let lead: Awaited<ReturnType<StoryWorld["devLead"]>>;
  let own: Client;
  let half: Awaited<ReturnType<typeof halfRegister>>;
  beforeAll(async () => {
    w = await storyWorld({ watched: true });
    lead = await w.devLead();
    const { chat } = await w.spawnAs(lead, "STORY-5");
    own = await w.agentOf(chat);
    half = await halfRegister(w.repo);
  });
  afterAll(() => w.close());

  const reason = { reason: "The list is empty.", addCriterion: false };
  it.each([
    ["Stop of a story that has no agent", "story.stop", "STORY-6", {}],
    ["Resume", "story.resume", "STORY-6", {}],
    ["Hold", "story.hold", "STORY-6", { held: true }],
    ["Accept", "story.accept", "STORY-6", {}],
    ["Mark done anyway", "story.markDone", "STORY-6", {}],
    ["Send back", "story.sendBack", "STORY-6", reason],
    ["Abandon, as it opens", "story.abandonCheck", "STORY-6", {}],
    ["Abandon", "story.abandon", "STORY-6", { keep: true, token: "seen" }],
    ["saving a card", "card.update", "STORY-6", { edit: { field: "title", from: "Spawn six", to: "Six" } }],
    ["Clear of a design review", "story.clearDesignReview", "STORY-6", {}],
    ["Send back of a draft", "draft.sendBack", "FEAT-2", reason],
    ["Approve of a feature", "feature.approve", "FEAT-2", {}],
    ["Merge to main", "feature.merge", "FEAT-2", {}],
    ["Not yet on a feature", "feature.askChanges", "FEAT-2", reason],
    ["Run checks again on a feature", "feature.rerunChecks", "FEAT-2", {}],
    ["Run checks again on a story", "story.rerunChecks", "STORY-6", {}],
    ["Approve of a draft", "draft.approve", "FEAT-2", {}],
    ["Reject of a draft", "draft.reject", "FEAT-2", {}],
    ["Write scenarios again", "feature.writeScenarios", "FEAT-2", {}],
    ["Pass of a scenario", "feature.uatResult", "FEAT-2", { scenario: 0, title: "It opens", result: "passed" }],
    ["Send to Dev Lead", "feature.uatSend", "FEAT-2", {}],
    ["feedback in a UAT run", "feature.uatFeedback", "FEAT-2", { text: "The title is long." }],
    ["Approve of knowledge", "knowledge.approve", "STORY-6", { review: {} }],
    ["Dismiss of knowledge", "knowledge.dismiss", "STORY-6", {}],
    ["Preview", "preview.start", "STORY-6", {}],
    ["the Browser pane", "browser.start", "STORY-6", { pane: "pane-1" }],
    ["Apply of a copy", "work.applyCopy", "STORY-6", { key: "main\n.featra/cards/STORY-6-six.md" }],
    ["Discard of a copy", "work.discardCopy", "STORY-6", { key: "main\n.featra/cards/STORY-6-six.md" }],
    ["reporting a bug", "bug.propose", "STORY-6", { cause: null }],
    ["filing a bug", "bug.file", "STORY-6", { title: "T", description: "", cause: null, placement: "project" }],
  ])("%s is refused with the scan's own error", async (_, method, id, more) => {
    const answer = await w.window.ask(method, { dir: w.dir, id, ...more });
    expect(answer.ok).toBe(false);
    expectUnread(answer);
  });

  const note = { note: "Half way." };
  const draft = {
    feature: { title: "Shaping", description: "Talk a feature through." },
    stories: [{ id: null, title: "Ask", story: "As a PM, I ask.", criteria: ["It asks"], tasks: ["Build"] }],
  };
  const scenario = { story: "STORY-6", criterion: 1, title: "It opens", steps: ["Open it"], expected: "It is open." };
  const lesson = { changes: [{ kind: "note", topic: "Folder", note: "Wait until it is there." }] };
  it.each([
    ["the story's own report", () => own.ask("card.update", note)],
    ["the Dev Lead's report", () => lead.agent.ask("card.update", { card: "STORY-5", ...note })],
    ["knowledge handed in", () => own.ask("knowledge.handIn", lesson)],
    ["the Dev Lead's message", () => lead.agent.ask("session.message", { story: "STORY-5", text: "Go on." })],
    [
      "changes marked as handled",
      () => lead.agent.ask("feature.changesHandled", { feature: "FEAT-2", reply: "All of it is done." }),
    ],
    ["the Dev Lead's bug report", () => lead.agent.ask("bug.report", { title: "Spawn hangs" })],
    ["a feature's summary", () => lead.agent.ask("feature.summary", { feature: "FEAT-2", summary: "Two stories." })],
    ["a draft", () => lead.agent.ask("cards.draft", draft)],
    [
      "a UAT failure put somewhere",
      () => lead.agent.ask("uat.routeFailure", { feature: "FEAT-2", scenario: "It opens", to: "STORY-6" }),
    ],
    [
      "UAT feedback put somewhere",
      () => lead.agent.ask("uat.routeFeedback", { feature: "FEAT-2", feedback: 1, to: "roadmap" }),
    ],
    ["UAT scenarios", () => lead.agent.ask("uat.scenarios", { feature: "FEAT-2", scenarios: [scenario] })],
  ])("%s is refused in an agent's words", async (_, ask) => {
    const answer = await ask();
    expect(answer.ok).toBe(false);
    expectUnread(answer, true);
  });

  it("goes through once the project can be read again", async () => {
    await half.finish();
    expect(await w.window.ask("story.stop", { dir: w.dir, id: "STORY-5" })).toMatchObject({ ok: true });
    expect(await own.ask("card.update", note)).toMatchObject({ ok: true });
  });
});

describe("Stop while the project can't be read", () => {
  let w: StoryWorld;
  beforeAll(async () => {
    w = await storyWorld({ watched: true, interruptMs: 50 });
  });
  afterAll(() => w.close());
  const ask = (method: string, id: string) => w.window.ask(method, { dir: w.dir, id });
  const session = async (id: string) => (await w.sessions()).find((c) => c.story?.id === id);

  it("ends the running turn and says the card isn't marked; a message goes on with it", async () => {
    const { run } = await w.spawnAs(await w.devLead(), "STORY-5");
    run.say(sdk.init("claude-sonnet-5-5", "session-5"), sdk.start("m1"), sdk.delta("Working on it."));
    const half = await halfRegister(w.repo);
    const stopped = await ask("story.stop", "STORY-5");
    expect(run.interrupts).toBe(1);
    expect(stopped.ok).toBe(false);
    expectUnread(stopped, false, STOP_MESSAGES.unmarked("STORY-5"));
    run.say(sdk.failure());
    await w.until(async () => (await session("STORY-5"))?.running === false);
    // Nothing runs any more, so nothing is said to have been stopped.
    expectUnread(await ask("story.stop", "STORY-5"));

    await half.finish();
    const { id } = (await session("STORY-5"))!;
    expect(await w.window.ask("chat.send", { id, text: "Go on." })).toMatchObject({ ok: true });
    await w.until(() => run.heard.length === 2);
    expect(run.interrupts).toBe(1);
  });
});

/** Runs once, the next time the services read `now`: Hold does between its read and its write. */
let onClock: (() => void) | null = null;
const now = () => {
  const run = onClock;
  onClock = null;
  run?.();
  return clockNow;
};

describe("a card written just before the project can't be read", () => {
  let w: StoryWorld;
  beforeAll(async () => {
    w = await storyWorld({ now });
  });
  afterAll(() => w.close());

  it("stands, and the log says why the project wasn't read again", async () => {
    await w.spawnAs(await w.devLead(), "STORY-5");
    const half = await halfRegister(w.repo);
    await half.finish();
    onClock = () => writeFileSync(join(w.repo.main, ".git", "worktrees", "half", "commondir"), "");
    // Spelled like this the project is allowed but has no watch, so the scan after the write fails for its caller.
    const held = await w.window.ask("story.hold", { dir: `${w.dir}/`, id: "STORY-5", held: true });
    expect(onClock).toBeNull();
    expect(held).toMatchObject({ ok: true });
    const line = w.logged.filter((said) => said.startsWith("The project couldn't be read again: "));
    expect(line).toEqual([expect.stringMatching(HALF_THERE)]);
    await half.finish();
    const tree = join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
    expect((await w.card("STORY-5", tree)).history.at(-1)).toMatchObject({ field: "held" });
  });
});
