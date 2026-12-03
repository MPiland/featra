/**
 * STORY-84: chat.send with attached files, over the real socket and the real services, with a real data folder. Only
 * the Agent SDK's `query` and the PATH lookup are faked. An image goes to the agent as an image in Claude's own message
 * format, every file is named in the attachments block so the agent reads the rest at its path, and the agent may read
 * the attachments folder, by the real path its files are named by (AC3); the thread's user event carries the files (AC4); a file Claude can't take, or one Featra
 * didn't save, is refused (AC5, the server's own check); and a chat's controls carry the provider's rules.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { HookInput, Options } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatEvent } from "@featra/work-format";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import { ATTACHMENTS_BLOCK_HEADER, readAttachmentsBlock } from "@featra/work-format/attachment-block";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { attachmentsDir } from "../src/chat-images.ts";
import { CLAUDE_ATTACHMENTS } from "../src/claude-input.ts";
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
const open = () => openFrames<ChatEvent>(`${server.url}?token=${TOKEN}`);

/** A JPEG's start, `width` by `height`: its SOI and SOF0 markers, as much as Featra reads. */
function jpegFile(width: number, height: number): Buffer {
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 3, 1, 0x11, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}

const files = {
  png: pngFile(800, 600, "png"),
  jpeg: jpegFile(640, 480),
  // Wider than Claude takes as an image: the agent reads it at its path instead.
  wide: pngFile(3000, 100, "png"),
  text: Buffer.from("line one\nline two\n"),
  pdf: Buffer.from("%PDF-1.7\n%âã\n"),
  exe: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]),
};
const paths: Record<keyof typeof files, string> = { png: "", jpeg: "", wide: "", text: "", pdf: "", exe: "" };
const NAMES: Record<keyof typeof files, string> = {
  png: "shot.png",
  jpeg: "photo.jpg",
  wide: "wide.png",
  text: "notes.md",
  pdf: "spec.pdf",
  exe: "tool.exe",
};

beforeAll(async () => {
  project = await tempFolder();
  data = await tempFolder();
  for (const key of Object.keys(files) as (keyof typeof files)[]) {
    const folder = join(attachmentsDir(data.dir), `f-${key}`);
    await mkdir(folder, { recursive: true });
    paths[key] = join(folder, NAMES[key]);
    await writeFile(paths[key], files[key]);
  }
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

type Block = { type: string; text?: string; source?: { media_type: string; data: string } };

/** What the session's PreToolUse hooks decide for a tool call, as Claude runs them: allow, deny, or none (it asks). */
async function preToolUse(options: Options, tool: string, input: Record<string, unknown>) {
  const decisions: string[] = [];
  for (const matcher of options.hooks?.PreToolUse ?? []) {
    for (const hook of matcher.hooks) {
      const call = { hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, tool_use_id: "t1" };
      const base = { session_id: "s1", transcript_path: "", cwd: project.dir };
      const out = await hook({ ...base, ...call } as HookInput, "t1", { signal: new AbortController().signal });
      const decided = (out as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput;
      if (decided?.permissionDecision) decisions.push(decided.permissionDecision);
    }
  }
  return decisions[0] ?? null;
}

describe("chat.send with attached files", () => {
  it("sends images as images and names every file for the agent to read, and the thread shows them", async () => {
    const socket = await open();
    try {
      socket.send({ id: 1, method: "chat.start", params: { dir: project.dir, role: "developer" } });
      const { id } = (await socket.next((f) => f.id === 1)).result as { id: string };
      socket.send({ id: 2, method: "chat.controls", params: { id } });
      expect((await socket.next((f) => f.id === 2)).result).toMatchObject({ attachments: CLAUDE_ATTACHMENTS });
      socket.send({ id: 3, method: "chat.watch", params: { id } });
      await socket.next((f) => f.id === 3);

      const sent = [paths.png, paths.jpeg, paths.wide, paths.text, paths.pdf];
      socket.send({ id: 4, method: "chat.send", params: { id, text: "Look.", attachments: sent } });
      expect(await socket.next((f) => f.id === 4)).toEqual({ id: 4, ok: true, result: null });
      expect((await socket.next((f) => f.data?.type === "user")).data).toEqual({
        type: "user",
        text: "Look.",
        attachments: [
          { name: "shot.png", path: paths.png, kind: "image" },
          { name: "photo.jpg", path: paths.jpeg, kind: "image" },
          { name: "wide.png", path: paths.wide, kind: "image" },
          { name: "notes.md", path: paths.text, kind: "text" },
          { name: "spec.pdf", path: paths.pdf, kind: "pdf" },
        ],
      });

      await until(() => claude.runs[0]?.heard.length === 1);
      const run = claude.runs[0]!;
      // The agent reads the attachments folder without asking, but it is none of the session's working folders.
      expect(run.options.additionalDirectories).toBeUndefined();
      expect(await preToolUse(run.options, "Read", { file_path: paths.text })).toBe("allow");
      const blocks = JSON.parse(run.heard[0]!) as Block[];
      expect(blocks.map((b) => b.type)).toEqual(["text", "image", "image", "text"]);
      expect(blocks[0]?.text).toBe("Look.");
      expect(blocks[1]?.source).toEqual({
        type: "base64",
        media_type: "image/png",
        data: files.png.toString("base64"),
      });
      expect(blocks[2]?.source).toEqual({
        type: "base64",
        media_type: "image/jpeg",
        data: files.jpeg.toString("base64"),
      });
      expect(blocks[3]?.text?.startsWith(ATTACHMENTS_BLOCK_HEADER)).toBe(true);
      const listed = readAttachmentsBlock(blocks[3]!.text!);
      expect(listed?.attachments.map((a) => a.path)).toEqual(sent);
      expect(blocks[3]?.text).toContain(
        `"path": ${JSON.stringify(paths.wide)},\n      "kind": "image",\n      "attached": false`,
      );
      expect(blocks[3]?.text).toContain(
        `"path": ${JSON.stringify(paths.png)},\n      "kind": "image",\n      "attached": true`,
      );
    } finally {
      socket.close();
    }
  });

  it("keeps the attached files read-only in Accept edits: an edit there is refused, one in the project goes by the mode", async () => {
    const socket = await open();
    const before = claude.runs.length;
    try {
      socket.send({ id: 1, method: "chat.start", params: { dir: project.dir, role: "developer" } });
      const { id } = (await socket.next((f) => f.id === 1)).result as { id: string };
      socket.send({ id: 2, method: "chat.configure", params: { id, change: { mode: "acceptEdits" } } });
      await socket.next((f) => f.id === 2);
      socket.send({ id: 3, method: "chat.send", params: { id, text: "Tidy it.", attachments: [paths.text] } });
      expect(await socket.next((f) => f.id === 3)).toMatchObject({ ok: true });
      await until(() => claude.runs[before]?.heard.length === 1);
      const { options } = claude.runs[before]!;
      expect(options.permissionMode).toBe("acceptEdits");
      expect(options.additionalDirectories).toBeUndefined();
      expect(await preToolUse(options, "Write", { file_path: paths.text, content: "x" })).toBe("deny");
      expect(await preToolUse(options, "Edit", { file_path: paths.text, old_string: "a", new_string: "b" })).toBe(
        "deny",
      );
      expect(await preToolUse(options, "MultiEdit", { file_path: paths.pdf, edits: [] })).toBe("deny");
      expect(await preToolUse(options, "NotebookEdit", { notebook_path: paths.text, new_source: "" })).toBe("deny");
      expect(await preToolUse(options, "Grep", { pattern: "line", path: attachmentsDir(data.dir) })).toBe("allow");
      expect(await preToolUse(options, "Write", { file_path: join(project.dir, "a.md"), content: "x" })).toBeNull();
      expect(await preToolUse(options, "Read", { file_path: join(project.dir, "a.md") })).toBeNull();
      expect(await preToolUse(options, "Bash", { command: "ls" })).toBeNull();
    } finally {
      socket.close();
    }
  });

  it("shows an attached JPEG in the thread", async () => {
    const socket = await open();
    try {
      socket.send({ id: 1, method: "chat.image", params: { path: paths.jpeg } });
      expect(await socket.next((f) => f.id === 1)).toEqual({
        id: 1,
        ok: true,
        result: `data:image/jpeg;base64,${files.jpeg.toString("base64")}`,
      });
    } finally {
      socket.close();
    }
  });

  it("refuses a kind Claude can't read, and a file Featra didn't save, and sends nothing", async () => {
    const socket = await open();
    const before = claude.runs.length;
    try {
      socket.send({ id: 1, method: "chat.start", params: { dir: project.dir, role: "developer" } });
      const { id } = (await socket.next((f) => f.id === 1)).result as { id: string };
      socket.send({
        id: 2,
        method: "chat.send",
        params: { id, text: "Run it.", attachments: [paths.text, paths.exe] },
      });
      expect(await socket.next((f) => f.id === 2)).toMatchObject({
        ok: false,
        error: ATTACHMENT_COPY.kind("tool.exe", CLAUDE_ATTACHMENTS.agent),
      });
      const outside = join(project.dir, "notes.md");
      await writeFile(outside, "mine");
      socket.send({ id: 3, method: "chat.send", params: { id, text: "Read it.", attachments: [outside] } });
      expect(await socket.next((f) => f.id === 3)).toMatchObject({ ok: false, error: ATTACHMENT_COPY.outside });
      socket.send({ id: 4, method: "chat.send", params: { id, text: "", attachments: "x" } });
      expect(await socket.next((f) => f.id === 4)).toMatchObject({ ok: false });
      expect(claude.runs).toHaveLength(before);
    } finally {
      socket.close();
    }
  });
});
