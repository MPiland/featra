/**
 * STORY-95 (the MCP side): `route_failure`, `route_feedback` and `mark_affected` through the real Featra MCP process
 * over stdio, into a real Featra server (its WebSocket, agent bridge, scanner, watches, card lane and UAT service) and
 * a real git repository. Only the platform is faked: the chat manager the server asks about, the clock, and the agents
 * (the test is the MCP host). The user's run is made through the UAT service, as the UAT view makes it.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  feedbackOf,
  newCard,
  notLeadOf,
  parseCard,
  scenariosOf,
  serializeCard,
  setStatus,
  TESTER_ROLE,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  type Card,
  type ChatSummary,
  type Scenario,
} from "@featra/work-format";
import {
  createAgentBridge,
  createAllowedProjects,
  createCardLane,
  createLogWriter,
  createRepoGit,
  createScanner,
  createServices,
  createUat,
  createWorkWatches,
  startServer,
  type AgentBridge,
  type RunningServer,
  type UatService,
  type WorkWatches,
} from "@featra/server";
import { TOOLS } from "../src/index.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const TESTER = "chat-1";
const LEAD = "lead-1";
const DEVELOPER = "dev-1";
const now = () => new Date("2026-12-01T10:00:00Z");
const BRANCH = "feature/1-ship";
const ONE: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "Home shows",
  story: "STORY-1",
};
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };

const gitEnv = (() => {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  return {
    ...env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
})();
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let root = "";
let project = "";
let server: RunningServer;
let bridge: AgentBridge;
let services: ReturnType<typeof createServices>;
let scanner: ReturnType<typeof createScanner>;
let watches: WorkWatches;
let uat: UatService;
const allowed = createAllowedProjects();
const clients: Client[] = [];
/** What each chat was sent. */
const sent: { id: string; text: string }[] = [];

const card = (id: string, type: "feature" | "story", parent: string | null, status: string): Card =>
  setStatus(
    newCard(
      { id, type, title: id === "FEAT-1" ? "Ship it" : id, status: "New", parent },
      "user",
      "2026-12-01T08:00:00Z",
    ),
    status,
    "user",
    "2026-12-01T09:00:00Z",
  );

async function settle() {
  for (let i = 0; i < 2; i++) {
    await watches.scan(project);
    await uat.idle();
  }
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "featra-mcp-uat-back-")));
  project = join(root, "project");
  await mkdir(join(project, ".featra", "cards"), { recursive: true });
  git(project, "init", "-q", "-b", "main");
  git(project, "config", "core.autocrlf", "false");
  git(project, "config", "commit.gpgsign", "false");
  git(project, "config", "user.name", "Test");
  git(project, "config", "user.email", "test@example.invalid");
  await writeFile(join(project, ".featra", "config.yaml"), "version: 1\nuat: true\n");
  for (const c of [card("FEAT-1", "feature", null, "active"), card("STORY-1", "story", "FEAT-1", "Done")])
    await writeFile(join(project, ".featra", "cards", `${c.id}-card.md`), serializeCard(c));
  git(project, "add", "-A");
  git(project, "commit", "-q", "-m", "plan");
  git(project, "checkout", "-q", "-b", BRANCH);
  await writeFile(join(project, "feature.txt"), "feature\n");
  git(project, "add", "-A");
  git(project, "commit", "-q", "-m", "work");
  git(project, "checkout", "-q", "main");

  scanner = createScanner(createRepoGit());
  watches = createWorkWatches(scanner, () => {});
  uat = createUat({
    scan: watches.scan,
    observe: watches.observe,
    allowed,
    lane: createCardLane(),
    now,
    chats: {
      start: async () => TESTER,
      send: (id, text) => void sent.push({ id, text }),
      // The Tester on FEAT-1, its Dev Lead, and the Dev Lead's story session on STORY-1.
      list: () =>
        [
          { id: TESTER, card: "FEAT-1", role: { id: TESTER_ROLE }, startedAt: now().toISOString() },
          { id: LEAD, role: { id: "dev-lead" } },
          { id: DEVELOPER, story: { id: "STORY-1", parent: LEAD }, role: { id: "developer" } },
        ] as unknown as ChatSummary[],
      open: async () => {},
      dirOf: () => project,
      ready: async () => {},
    },
    tools: async () => true,
    log: () => {},
  });
  allowed.set([project]);
  await watches.watch(project, () => {});
  await settle();
  const roles: Record<string, string> = { [TESTER]: TESTER_ROLE, [LEAD]: "dev-lead", [DEVELOPER]: "developer" };
  bridge = createAgentBridge({
    entry: MAIN,
    enabled: () => Promise.resolve(true),
    chats: {
      info: (id) => (roles[id] ? { dir: project, session: `${roles[id]} chat 1a2b3c4d`, role: roles[id] } : null),
      report: () => {},
      retitle: () => {},
    },
    writer: createLogWriter({ fs: { read: async () => null, write: async () => {} }, now }),
    scenarios: uat,
  });
  services = createServices({ allowed: createAllowedProjects(), log: () => {} });
  server = await startServer({ token: "window-token-0123456789", api: services.api, agents: bridge, log: () => {} });
  bridge.setPort(server.port);

  // The user's run: Sign in fails with a note, Sign out passes, and the failure goes to the Dev Lead.
  await uat.save(project, { feature: "FEAT-1", scenarios: [ONE, TWO] }, TESTER);
  await settle();
  const result = (scenario: number, r: "passed" | "failed", note?: string) =>
    uat.result({ dir: project, id: "FEAT-1", scenario, title: [ONE, TWO][scenario]!.title, result: r, note });
  await result(0, "failed", "The home page never shows");
  await result(1, "passed");
  await uat.feedback(project, "FEAT-1", "The button could be bigger");
  await settle();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

afterAll(async () => {
  await server.close();
  await services.close();
  uat.close();
  await uat.idle();
  allowed.set([]);
  watches.close();
  await scanner.close();
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function agent(chat: string): Promise<Client> {
  const spec = await bridge.attach({ id: chat, dir: project });
  if (!spec) throw new Error("The bridge offered no MCP.");
  const client = new Client({ name: "agent", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ ...spec, stderr: "pipe" }));
  clients.push(client);
  return client;
}

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0]?.text ?? "";
const call = async (chat: string, name: string, args: Record<string, unknown>) =>
  text(await (await agent(chat)).callTool({ name, arguments: args }));
const onBranch = (id: string) => parseCard(git(project, "show", `${BRANCH}:.featra/cards/${id}-card.md`) + "\n");

describe("the STORY-95 tools through the Featra MCP", () => {
  it("are listed with their own descriptions", async () => {
    const { tools } = await (await agent(LEAD)).listTools();
    for (const name of ["route_failure", "route_feedback", "mark_affected"]) {
      expect(tools.find((t) => t.name === name)?.description).toBe(TOOLS.find((t) => t.name === name)?.description);
    }
    expect(sent.filter((m) => m.id === LEAD).map((m) => m.text.split(":")[0])).toEqual([
      "UAT failures for FEAT-1, Ship it",
      "UAT feedback on FEAT-1 (#1)",
    ]);
  });

  it("refuses bad input and a story session, and writes nothing", async () => {
    const before = git(project, "rev-parse", BRANCH);
    expect(await call(LEAD, "route_failure", { feature: "FEAT-1", scenario: "Sign in" })).toBe(
      `Not sent. ${UAT_BACK_MESSAGES.badRoute}`,
    );
    expect(await call(DEVELOPER, "route_failure", { feature: "FEAT-1", scenario: "Sign in", to: "STORY-1" })).toBe(
      `Not sent. ${notLeadOf("FEAT-1")}`,
    );
    expect(await call(LEAD, "mark_affected", { feature: "FEAT-1", scenarios: [] })).toBe(
      `Not marked. ${UAT_MESSAGES.notTester}`,
    );
    expect(git(project, "rev-parse", BRANCH)).toBe(before);
  });

  it("reopens the failure's story for the Dev Lead, with the note, and records where it went", async () => {
    const answer = await call(LEAD, "route_failure", { feature: "feat-1", scenario: "Sign in", to: "story-1" });
    expect(answer).toBe(`${UAT_BACK_MESSAGES.routed("Sign in", "STORY-1")} ${UAT_BACK_MESSAGES.reopened("STORY-1")}`);
    const story = onBranch("STORY-1");
    expect(story.status).not.toBe("Done");
    expect(story.history.some((e) => e.field === "reopened")).toBe(true);
    expect(story.tasks.map((t) => t.text).join("\n")).toContain("The home page never shows");
    expect(scenariosOf(onBranch("FEAT-1"))[0]?.sentTo).toBe("STORY-1");
  });

  it("records the Dev Lead's word on where the feedback went", async () => {
    const answer = await call(LEAD, "route_feedback", { feature: "FEAT-1", feedback: 1, to: "roadmap" });
    expect(answer).not.toMatch(/^Not /);
    expect(feedbackOf(onBranch("FEAT-1"))).toEqual([{ text: "The button could be bigger", to: "roadmap" }]);
  });
});
