/**
 * What an agent is told of a card whose worktree folder is missing (BUG-107): which folder, and to ask the user for it.
 * It isn't given the command that has git forget the worktree, which only the user decides (BUG-102). The real agent
 * socket, services, scanner and git; only the Agent SDK and the clock are faked (story-fixture.ts).
 */
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { missingForAgent, move } from "./missing-folder.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let lead: Client;
beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: edit\nmaxStoryAgents: 10\n", watched: true });
  lead = await w.agentOf(w.drafter);
});
afterAll(() => w.close());

async function ask(agent: Client, method: string, params: Record<string, unknown>) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method, params });
  return agent.socket.next((f) => f.id === id);
}
const away = () => join(w.repo.root, "away");
const report = { note: "Halfway." };
const knowledge = { changes: [{ kind: "note", topic: "Suites", note: "Run them one at a time." }] };
const told = (id: string, folder: string) => ({
  ok: false,
  error: `${id}'s folder ${folder} is missing. Ask the user to bring it back.`,
});

it("tells a story's session and its Dev Lead which folder is missing, and takes the report once it is back", async () => {
  const folder = join(w.repo.main, ".claude", "worktrees", "STORY-5-spawn-five");
  const session = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-5")).chat);
  await move(folder, away());

  expect(await ask(session, "card.update", report)).toMatchObject(told("STORY-5", folder));
  expect(await ask(session, "knowledge.handIn", knowledge)).toMatchObject(told("STORY-5", folder));
  expect(await ask(lead, "card.update", { card: "STORY-5", ...report })).toMatchObject(told("STORY-5", folder));

  // Another story's session is refused by whose card it is, and isn't told to ask for the folder.
  const other = await w.agentOf((await w.spawnAs({ agent: lead }, "STORY-6")).chat);
  expect(await ask(other, "card.update", { card: "STORY-5", ...report })).toMatchObject({
    ok: false,
    error: "A story session can update only its own card, STORY-6.",
  });

  await move(away(), folder);
  expect(await ask(session, "card.update", report)).toMatchObject({ ok: true });
});

it("tells the Dev Lead which folder is missing while main's copy of the card still shows", async () => {
  const folder = w.repo.worktree("featra/story-20-later", "story-20");
  const later = { ...(await w.card("STORY-6", w.repo.main)), id: "STORY-20", title: "Later" };
  await w.repo.write(w.repo.main, later);
  await w.repo.write(folder, later);
  await move(folder, away());
  expect(await ask(lead, "card.update", { card: "STORY-20", ...report })).toMatchObject(told("STORY-20", folder));
  expect(await ask(lead, "story.spawn", { story: "STORY-20" })).toMatchObject({
    ok: false,
    error: missingForAgent(folder),
  });

  // The card shows, so whose it is is known: a chat that may not report on it isn't told to ask for the folder.
  const { agent: other } = await w.devLead();
  expect(await ask(other, "card.update", { card: "STORY-20", ...report })).toMatchObject({
    ok: false,
    error: "STORY-20 isn't yours to update: only its own story session and its feature's Dev Lead can.",
  });
});
