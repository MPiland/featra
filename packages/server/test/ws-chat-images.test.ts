/**
 * STORY-76: chat.send with annotations and their screenshots' paths, and chat.image, over the real socket and the real services, with a real data
 * folder. Only the Agent SDK's `query` and the PATH lookup are faked.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatEvent } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import { IMAGE_MESSAGES, attachmentsDir } from "../src/chat-images.ts";
import { createServices } from "../src/services.ts";
import { startServer, type RunningServer } from "../src/ws-server.ts";
import { fakeClaude } from "./fake-query.ts";
import { tempFolder } from "./temp-folder.ts";
import { until } from "./until.ts";
import { openFrames } from "./ws-frames.ts";
import { pngFile } from "./png-file.ts";

const TOKEN = "test-token-0123456789";
const allowed = createAllowedProjects();
const claude = fakeClaude("/usr/local/bin/claude");
let services: ReturnType<typeof createServices>;
let server: RunningServer;
let project: Awaited<ReturnType<typeof tempFolder>>;
let data: Awaited<ReturnType<typeof tempFolder>>;
let shot: string;
const shotFile = pngFile(800, 600, "png");
const open = () => openFrames<ChatEvent>(`${server.url}?token=${TOKEN}`);

beforeAll(async () => {
  project = await tempFolder();
  data = await tempFolder();
  const folder = join(attachmentsDir(data.dir), "send-1");
  await mkdir(folder, { recursive: true });
  shot = join(folder, "annotation-1.png");
  await writeFile(shot, shotFile);
  allowed.set([project.dir]);
  services = createServices({ allowed, log: () => {}, claude: claude.deps, dataDir: data.dir });
  server = await startServer({ token: TOKEN, api: services.api, log: () => {} });
});

afterAll(async () => {
  await server.close();
  await services.close();
  await project.dispose();
  await data.dispose();
});

const annotation = (screenshot: string) => ({
  number: 1,
  comment: "Bigger",
  screenshot,
  page: { kind: "elements", url: "http://localhost:5173/", elements: [] },
});

describe("chat.send with annotations", () => {
  it("sends the text, each screenshot read from the data folder, and the details, and refuses one from elsewhere", async () => {
    const socket = await open();
    try {
      socket.send({ id: 1, method: "chat.start", params: { dir: project.dir, role: "developer" } });
      const { id } = (await socket.next((f) => f.id === 1)).result as { id: string };
      const outside = join(project.dir, "annotation-1.png");
      await writeFile(outside, "png");
      socket.send({ id: 2, method: "chat.send", params: { id, text: "Look.", annotations: [annotation(outside)] } });
      expect(await socket.next((f) => f.id === 2)).toMatchObject({ id: 2, ok: false, error: IMAGE_MESSAGES.outside });
      socket.send({ id: 3, method: "chat.send", params: { id, text: "Look.", annotations: "not a list" } });
      expect(await socket.next((f) => f.id === 3)).toMatchObject({ id: 3, ok: false });
      expect(claude.runs).toHaveLength(0);

      socket.send({ id: 4, method: "chat.send", params: { id, text: "Look.", annotations: [annotation(shot)] } });
      expect(await socket.next((f) => f.id === 4)).toEqual({ id: 4, ok: true, result: null });
      await until(() => claude.runs[0]?.heard.length === 1);
      const blocks = JSON.parse(claude.runs[0]!.heard[0]!) as { type: string; text?: string }[];
      expect(blocks.slice(0, 2)).toEqual([
        { type: "text", text: "Look." },
        {
          type: "image",
          source: { type: "base64", media_type: "image/png", data: shotFile.toString("base64") },
        },
      ]);
      expect(blocks[2]?.text?.startsWith(DETAILS_COPY.header)).toBe(true);
      expect(blocks).toHaveLength(3);

      socket.send({ id: 5, method: "chat.image", params: { path: shot } });
      expect(await socket.next((f) => f.id === 5)).toEqual({
        id: 5,
        ok: true,
        result: `data:image/png;base64,${shotFile.toString("base64")}`,
      });
      socket.send({ id: 6, method: "chat.image", params: { path: outside } });
      expect(await socket.next((f) => f.id === 6)).toEqual({ id: 6, ok: true, result: null });
    } finally {
      socket.close();
    }
  });
});
