/**
 * A story session's own Featra MCP process over stdio, into the real Featra services (agent bridge, WebSocket server,
 * story runner, worktrees, card writes, chat manager) on a real git repository with a started feature. Only the
 * platform is faked: the Agent SDK (a recording `query`) and the clock. Shared by the update_card and
 * hand_in_knowledge tests (STORY-10, STORY-97).
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll } from "vitest";
import { newCard, parseCard, serializeCard, setStatus } from "@featra/work-format";
import {
  createAllowedProjects,
  createServices,
  startServer,
  type Api,
  type ClaudeDeps,
  type RunningServer,
} from "@featra/server";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const NOW = new Date("2026-11-10T09:00:00Z");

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
export const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** The Agent SDK's `query`, faked: it records each session's messages and never answers. */
const claude: ClaudeDeps = {
  locate: async () => "/usr/local/bin/claude",
  env: {},
  loadQuery: async () =>
    (({ prompt }: { prompt: AsyncIterable<unknown> }) => {
      let done!: () => void;
      const over = new Promise<void>((resolve) => (done = resolve));
      void (async () => {
        for await (const m of prompt) void m;
        done();
      })();
      const stream = {
        [Symbol.asyncIterator]: () => ({ next: () => over.then(() => ({ done: true as const, value: undefined })) }),
      };
      return Object.assign(stream, { interrupt: async () => {}, close: () => {} });
    }) as never,
};

const story = (n: number, title: string) => ({
  ...newCard(
    { id: `STORY-${n}`, type: "story", title, status: "New", parent: "FEAT-1" },
    "user",
    "2026-11-10T08:00:00Z",
  ),
  description: `Do ${title}.`,
});

export const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]?.text ?? "";
export const isError = (r: unknown) => (r as { isError?: boolean }).isError === true;
export const update = (client: Client, args: Record<string, unknown>) =>
  client.callTool({ name: "update_card", arguments: args });

/** The project, filled in before the tests run: the Dev Lead `lead` spawned STORY-9 (`nine`) and STORY-10. */
export interface StorySession {
  project: string;
  worktree: string;
  lead: string;
  nine: string;
  call: (method: Parameters<Api>[0], params: unknown) => Promise<unknown>;
  agent: (id: string) => Promise<Client>;
  cardFile: () => Promise<string>;
}

/** Sets up the project before the file's tests and tears it down after them. */
export function storySession(): StorySession {
  let root = "";
  let server: RunningServer;
  let services: ReturnType<typeof createServices>;
  const clients: Client[] = [];
  const connection = { push: () => {}, keep: () => {}, unwatch: () => false };
  const s: StorySession = {
    project: "",
    worktree: "",
    lead: "",
    nine: "",
    call: (method, params) => services.api(method, params, 1, connection),
    agent: async (id) => {
      const spec = await services.agents.attach({ id, dir: s.project });
      if (!spec) throw new Error("The bridge offered no MCP.");
      const client = new Client({ name: "agent", version: "0.0.0" });
      await client.connect(new StdioClientTransport({ ...spec, stderr: "pipe" }));
      clients.push(client);
      return client;
    },
    cardFile: () => readFile(join(s.worktree, ".featra", "cards", "STORY-9-card.md"), "utf8"),
  };

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "featra-mcp-update-")));
    const project = join(root, "project");
    s.project = project;
    await mkdir(join(project, ".featra", "cards"), { recursive: true });
    git(project, "init", "-q", "-b", "main");
    git(project, "config", "core.autocrlf", "false");
    git(project, "config", "user.name", "Test");
    git(project, "config", "user.email", "test@example.invalid");
    git(project, "config", "commit.gpgsign", "false");
    await writeFile(join(project, ".featra", "config.yaml"), "version: 1\nmaxStoryAgents: 2\n");
    const feature = setStatus(
      newCard(
        { id: "FEAT-1", type: "feature", title: "Delegation", status: "draft", parent: null },
        "user",
        "2026-11-10T08:00:00Z",
      ),
      "approved",
      "user",
      "2026-11-10T08:30:00Z",
    );
    for (const c of [feature, story(9, "Spawn nine"), story(10, "Spawn ten")]) {
      await writeFile(join(project, ".featra", "cards", `${c.id}-card.md`), serializeCard(c));
    }
    git(project, "add", "-A");
    git(project, "commit", "-q", "-m", "plan");

    const allowed = createAllowedProjects();
    allowed.set([project]);
    services = createServices({ allowed, log: () => {}, now: () => NOW, claude, mcpEntry: MAIN });
    server = await startServer({
      token: "window-token-0123456789",
      api: services.api,
      agents: services.agents,
      log: () => {},
    });
    services.agents.setPort(server.port);
    await s.call("feature.start", { dir: project, id: "FEAT-1" });
    s.lead = ((await s.call("chat.start", { dir: project, role: "dev-lead" })) as { id: string }).id;
    const leadClient = await s.agent(s.lead);
    for (const id of ["STORY-9", "STORY-10"]) {
      const started = await leadClient.callTool({ name: "spawn_session", arguments: { story: id } });
      if (isError(started)) throw new Error(`Spawn refused: ${text(started)}`);
    }
    const listed = (await s.call("chat.list", { dir: project })) as { chats: { id: string; story?: { id: string } }[] };
    s.nine = listed.chats.find((c) => c.story?.id === "STORY-9")?.id ?? "";
    if (s.nine === "") throw new Error("No story session for STORY-9.");
    s.worktree = join(project, ".claude", "worktrees", "STORY-9-spawn-nine");
    // The owner copy is the worktree's: give the story a criterion and a task to tick.
    const card = parseCard(await s.cardFile());
    await writeFile(
      join(s.worktree, ".featra", "cards", "STORY-9-card.md"),
      serializeCard({
        ...card,
        acs: [{ text: "It reports", done: false, test: null }],
        tasks: [{ text: "Report it", done: false }],
      }),
    );
  });

  afterAll(async () => {
    await Promise.all(clients.map((c) => c.close()));
    await server.close();
    await services.close();
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  return s;
}
