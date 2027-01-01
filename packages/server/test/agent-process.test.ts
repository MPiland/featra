/**
 * BUG-153: the agent's process ends with its chat, also in the middle of a turn, when it doesn't stop on the end of its
 * input. The real chat manager, Claude adapter, Agent SDK and process; only `claude` itself is `busy-agent.mjs`.
 */
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createChatManager, type ChatManager } from "../src/chat-manager.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import { loadAgentQuery } from "../src/claude-sdk.ts";
import { createRoleRegistry } from "../src/role-registry.ts";
import { until } from "./until.ts";

const BUSY_AGENT = fileURLToPath(new URL("busy-agent.mjs", import.meta.url));

let dir: string;
let manager: ChatManager;
let pid: number | null;

const alive = () => {
  if (pid === null) return false;
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeEach(async () => {
  pid = null;
  dir = await mkdtemp(join(tmpdir(), "featra-agent-"));
  const file = join(dir, "pid");
  const env = { ...process.env, AGENT_PID_FILE: file };
  manager = createChatManager({
    providers: [createClaudeProvider({ loadQuery: () => loadAgentQuery({}), locate: async () => BUSY_AGENT, env })],
    roles: createRoleRegistry(),
  });
  const id = await manager.start(dir, "developer");
  manager.send(id, "Build it");
  await until(() => existsSync(file));
  pid = Number(await readFile(file, "utf8"));
});
afterEach(async () => {
  manager.close();
  if (pid !== null && alive()) process.kill(pid);
  await until(() => !alive());
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

it.each<[string, () => void]>([
  ["Featra closes", () => manager.close()],
  ["its project closes", () => manager.closeProjects(() => false)],
])("ends an agent in the middle of a turn when %s", async (_, close) => {
  expect(alive()).toBe(true);
  close();
  await until(() => !alive());
  expect(alive()).toBe(false);
});
