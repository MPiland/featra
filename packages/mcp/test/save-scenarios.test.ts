/**
 * STORY-93 AC2 (the MCP side): `save_scenarios` through the real Featra MCP process over stdio, into a real Featra
 * server (its WebSocket, agent bridge, scanner, watches, card lane and UAT service) and a real git repository. Only the
 * platform is faked: the chat manager the server asks about, the clock, and the agent (the test is the MCP host).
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
  newCard,
  parseCard,
  serializeCard,
  setStatus,
  TESTER_ROLE,
  UAT_MESSAGES,
  uatStatusOf,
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
const DEVELOPER = "chat-2";
const now = () => new Date("2026-12-01T10:00:00Z");
const CARD = ".featra/cards/FEAT-1-card.md";
const BRANCH = "feature/1-ship";
const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "The home page shows",
  story: "STORY-1",
};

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
const settings = { enabled: true };
const clients: Client[] = [];
/** The chats the UAT service started: the Tester it starts on FEAT-1 takes the id TESTER. */
const started: { id: string; card?: string }[] = [];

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

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "featra-mcp-scenarios-")));
  project = join(root, "project");
  await mkdir(join(project, ".featra", "cards"), { recursive: true });
  git(project, "init", "-q", "-b", "main");
  git(project, "config", "core.autocrlf", "false");
  git(project, "config", "commit.gpgsign", "false");
  // The server's own commits run with the user's git environment, not this file's: a CI runner has no global identity.
  git(project, "config", "user.name", "Test");
  git(project, "config", "user.email", "test@example.invalid");
  await writeFile(join(project, ".featra", "config.yaml"), "version: 1\nuat: true\n");
  // FEAT-1 is in progress on its branch, and its one story is Done: it waits at UAT.
  for (const c of [card("FEAT-1", "feature", null, "active"), card("STORY-1", "story", "FEAT-1", "Done")])
    await writeFile(join(project, ".featra", "cards", `${c.id}-card.md`), serializeCard(c));
  git(project, "add", "-A");
  git(project, "commit", "-q", "-m", "plan");
  // The story's work is on the feature's branch, which the feature owns its card on.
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
      start: async (_dir, _role, on) => {
        started.push({ id: TESTER, ...(on ? { card: on } : {}) });
        return TESTER;
      },
      send: () => {},
      list: () =>
        [
          ...started.map((c) => ({
            id: c.id,
            card: c.card,
            role: { id: TESTER_ROLE },
            startedAt: now().toISOString(),
          })),
          { id: DEVELOPER, card: "FEAT-1", role: { id: "developer" } },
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
  for (let i = 0; i < 2; i++) {
    await watches.scan(project);
    await uat.idle();
  }
  bridge = createAgentBridge({
    entry: MAIN,
    enabled: () => Promise.resolve(settings.enabled),
    chats: {
      info: (id) =>
        id === TESTER
          ? { dir: project, session: "Tester chat 1a2b3c4d", role: TESTER_ROLE }
          : id === DEVELOPER
            ? { dir: project, session: "Developer chat 5e6f7a8b", role: "developer" }
            : null,
      report: () => {},
      retitle: () => {},
    },
    writer: createLogWriter({ fs: { read: async () => null, write: async () => {} }, now }),
    scenarios: uat,
  });
  services = createServices({ allowed: createAllowedProjects(), log: () => {} });
  server = await startServer({ token: "window-token-0123456789", api: services.api, agents: bridge, log: () => {} });
  bridge.setPort(server.port);
});

afterEach(async () => {
  settings.enabled = true;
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

async function agent(chat = TESTER): Promise<Client> {
  const spec = await bridge.attach({ id: chat, dir: project });
  if (!spec) throw new Error("The bridge offered no MCP.");
  const client = new Client({ name: "agent", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ ...spec, stderr: "pipe" }));
  clients.push(client);
  return client;
}

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0]?.text ?? "";
const isError = (result: unknown) => (result as { isError?: boolean }).isError === true;
const call = (client: Client, args: Record<string, unknown>) =>
  client.callTool({ name: "save_scenarios", arguments: args });
const onBranch = () => parseCard(git(project, "show", `${BRANCH}:${CARD}`) + "\n");

describe("save_scenarios through the Featra MCP (STORY-93 AC2)", () => {
  it("is listed with the description that teaches the Tester to write from the criteria, not the code", async () => {
    expect(started).toEqual([{ id: TESTER, card: "FEAT-1" }]);
    const { tools } = await (await agent()).listTools();
    const tool = tools.find((t) => t.name === "save_scenarios");
    expect(tool?.description).toBe(TOOLS.find((t) => t.name === "save_scenarios")?.description);
    for (const cue of ["acceptance criteria", "not from the code", "replaces", "tester"])
      expect(tool?.description?.toLowerCase()).toContain(cue);
    expect(tool?.inputSchema.required).toEqual(["feature", "scenarios"]);
  });

  it("refuses another chat, bad input and a project with the MCP off, and writes nothing", async () => {
    const before = git(project, "rev-parse", BRANCH);
    const developer = await call(await agent(DEVELOPER), { feature: "FEAT-1", scenarios: [SCENARIO] });
    expect(isError(developer)).toBe(true);
    expect(text(developer)).toBe(`Not saved. ${UAT_MESSAGES.notTester}`);
    const tester = await agent();
    const none = await call(tester, { feature: "FEAT-1", scenarios: [] });
    expect(text(none)).toBe(`Not saved. ${UAT_MESSAGES.none}`);
    settings.enabled = false;
    const off = await call(tester, { feature: "FEAT-1", scenarios: [SCENARIO] });
    expect(text(off)).toBe("Not saved. Featra MCP is off for this project.");
    expect(git(project, "rev-parse", BRANCH)).toBe(before);
    expect(uatStatusOf(onBranch())).toBe("writing");
  });

  it("saves the Tester's scenarios on the feature's card on its branch, and the feature is ready to test", async () => {
    const saved = await call(await agent(), { feature: "feat-1", scenarios: [SCENARIO] });
    expect(isError(saved)).toBe(false);
    expect(text(saved)).toBe(UAT_MESSAGES.saved("FEAT-1", 1));
    const written = onBranch();
    expect(uatStatusOf(written)).toBe("ready");
    expect(written.history.at(-1)).toMatchObject({ field: "uat", to: "ready", by: `session:${TESTER}` });
    expect(written.extraSections.find((s) => s.heading === "Scenarios")?.content).toContain("### Sign in");
    expect(git(project, "symbolic-ref", "HEAD")).toBe("refs/heads/main");
  });
});
