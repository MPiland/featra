/**
 * STORY-97 final review: who is told to hand in, and that they still are after a restart or a role change. A story
 * session (the Developer) is told to hand in before Acceptance; the Dev Lead, the only chat that may hand in for a bug,
 * is told to when it closes one. Real session manager, Claude adapter, JSON store, role registry and work-format rules;
 * faked are the SDK's `query`, the folder Claude's session files live in, the clock, the project's knowledge setting
 * and the worktree the spawner would make (the session works in the project's own folder).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bugHandInRule, handInRule, HAND_IN_TOOL, type KnowledgePermission } from "@featra/work-format";
import { createChatManager, type ChatManager } from "../src/chat-manager.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import { fileChatStore } from "../src/chat-store.ts";
import { createRoleRegistry, rolesWithHandIn } from "../src/role-registry.ts";
import { claudeHome, projectFolder, sessionLines } from "./claude-sessions.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { tempFolder } from "./temp-folder.ts";
import { until } from "./until.ts";

let home: Awaited<ReturnType<typeof claudeHome>>;
let project: Awaited<ReturnType<typeof projectFolder>>;
let data: Awaited<ReturnType<typeof tempFolder>>;
let knowledge: KnowledgePermission = "edit";
const managers: ChatManager[] = [];

beforeAll(async () => {
  home = await claudeHome();
  project = await projectFolder();
});
afterAll(async () => {
  await project.dispose();
  await home.dispose();
});
beforeEach(async () => {
  data = await tempFolder();
  knowledge = "edit";
});
afterEach(async () => {
  for (const m of managers.splice(0)) m.close();
  await data.dispose();
});

/** The app, started (or started again) on the same data folder, with roles as a project's chats run them. */
function app() {
  const claude = fakeClaude();
  const manager = createChatManager({
    providers: [createClaudeProvider(claude.deps)],
    roles: rolesWithHandIn(createRoleRegistry(), async () => knowledge),
    store: fileChatStore(data.dir),
    now: () => new Date("2026-11-11T10:00:00.000Z"),
  });
  managers.push(manager);
  return { ...claude, manager };
}
type App = ReturnType<typeof app>;

const prompt = (run: { options: { systemPrompt?: unknown } }) => JSON.stringify(run.options.systemPrompt);
const told = (rule: string | null) => JSON.stringify(rule).slice(1, -1);

/** A story session started in the project's folder, its first turn over: its Claude session `session` is on disk. */
async function story(a: App, session: string) {
  const { chat } = await a.manager.startStory({
    dir: project.dir,
    roleId: "developer",
    story: { id: "STORY-5", parent: null, feature: "FEAT-2", featureTitle: "Delegation" },
    prepare: async () => ({ cwd: project.dir, first: "Do STORY-5.", undo: async () => {} }),
  });
  await until(() => (a.runs[0]?.heard.length ?? 0) === 1);
  a.runs[0]!.say(
    sdk.init("claude-sonnet-5-5", session),
    sdk.assistant("m1", [sdk.text("Done.")]),
    sdk.success("Done."),
  );
  await until(() => a.manager.list(project.dir)[0]?.running === false);
  await sessionLines(project.dir, session)
    .prompt("Do STORY-5.")
    .reply("m1", [sdk.text("Done.")])
    .write();
  return chat;
}

/** The next turn `chat` runs, once it has heard `text`. */
async function turn(a: App, chat: string, text: string) {
  const before = a.runs.length;
  a.manager.send(chat, text);
  await until(() => (a.runs[before]?.heard.length ?? 0) === 1);
  return a.runs[before]!;
}

describe("a story session keeps its hand-in rule", () => {
  it("after the app starts again and the chat is loaded from what was saved", async () => {
    const first = app();
    const chat = await story(first, sessionLines(project.dir).session);
    expect(prompt(first.runs[0]!)).toContain(told(handInRule("edit")));
    await first.manager.flush();
    first.manager.close();

    const second = app();
    await second.manager.ready();
    await second.manager.open(chat);
    expect(prompt(await turn(second, chat, "Go on."))).toContain(told(handInRule("edit")));
  });

  it("after its role is changed away and back", async () => {
    const a = app();
    const chat = await story(a, sessionLines(project.dir).session);
    await a.manager.configure(chat, { role: "qa" });
    expect(prompt(await turn(a, chat, "Check it."))).not.toContain(HAND_IN_TOOL);
    a.runs.at(-1)!.say(sdk.success("Checked."));
    await until(() => a.manager.list(project.dir)[0]?.running === false);
    await a.manager.configure(chat, { role: "developer" });
    expect(prompt(await turn(a, chat, "Go on."))).toContain(told(handInRule("edit")));
  });
});

describe("the Dev Lead is told to hand in for the bugs it closes", () => {
  it("follows the knowledge setting, and is told nothing under Read only", async () => {
    const a = app();
    for (const k of ["edit", "propose"] as const) {
      knowledge = k;
      const lead = await a.manager.start(project.dir, "dev-lead");
      const run = await turn(a, lead, "Plan the work.");
      expect(prompt(run)).toContain("You are the Dev Lead");
      expect(prompt(run)).toContain(told(bugHandInRule(k)));
      expect(prompt(run)).not.toContain(told(handInRule(k)));
    }
    knowledge = "read-only";
    const lead = await a.manager.start(project.dir, "dev-lead");
    expect(prompt(await turn(a, lead, "Plan the work."))).not.toContain(HAND_IN_TOOL);
  });
});
