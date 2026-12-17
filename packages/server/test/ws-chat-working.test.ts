/**
 * STORY-91: `chat.working` over the real socket and the real services: how many agents are working, answered as the
 * watch starts and pushed as it changes. Only the Agent SDK's `query` and the PATH lookup are faked.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WorkingAgents } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createServices } from "../src/services.ts";
import { untimedLog } from "./untimed-log.ts";
import { startServer, type RunningServer } from "../src/ws-server.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { tempFolder } from "./temp-folder.ts";
import { until } from "./until.ts";
import { openFrames } from "./ws-frames.ts";

const TOKEN = "test-token-0123456789";
const allowed = createAllowedProjects();
const logged: string[] = [];
const claude = fakeClaude();
const services = createServices({
  allowed,
  log: untimedLog(logged),
  claude: { ...claude.deps, locate: async () => "/usr/local/bin/claude" },
});
let server: RunningServer;
let project: { dir: string; dispose: () => Promise<void> };

beforeAll(async () => {
  project = await tempFolder();
  allowed.set([project.dir]);
  server = await startServer({ token: TOKEN, api: services.api, log: untimedLog(logged) });
});

afterAll(async () => {
  await server.close();
  await services.close();
  await project.dispose();
});

describe("STORY-91: chat.working", () => {
  it("answers the count, then pushes it as a turn starts and ends, until unwatched", async () => {
    const socket = await openFrames<WorkingAgents>(`${server.url}?token=${TOKEN}`);
    try {
      socket.send({ id: 1, method: "chat.working", params: {} });
      expect(await socket.next((f) => f.id === 1)).toEqual({ id: 1, ok: true, result: { count: 0 } });

      socket.send({ id: 2, method: "chat.start", params: { dir: project.dir, role: "developer" } });
      const { id } = (await socket.next((f) => f.id === 2)).result as { id: string };
      socket.send({ id: 3, method: "chat.send", params: { id, text: "hello" } });
      expect(await socket.next((f) => f.event === "chat.working")).toMatchObject({ watch: 1, data: { count: 1 } });

      await until(() => claude.runs[0]?.heard.length === 1);
      claude.runs[0]!.say(sdk.init(), sdk.start("m1"), sdk.delta("Hi"), sdk.success());
      expect(await socket.next((f) => f.event === "chat.working" && f.data?.count === 0)).toMatchObject({ watch: 1 });

      socket.send({ id: 4, method: "work.unwatch", params: { watch: 1 } });
      await socket.next((f) => f.id === 4);
      const pushes = socket.frames.filter((f) => f.event === "chat.working").length;
      socket.send({ id: 5, method: "chat.send", params: { id, text: "again" } });
      await socket.next((f) => f.id === 5);
      // The agent has the second message: its turn is running, and the watch that stopped hears nothing of it.
      await until(() => claude.runs[0]?.heard.length === 2);
      expect(socket.frames.filter((f) => f.event === "chat.working")).toHaveLength(pushes);
    } finally {
      socket.close();
    }
    expect(logged).toEqual([]);
  });
});
