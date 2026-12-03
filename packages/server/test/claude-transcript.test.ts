/**
 * STORY-44 AC2: a chat's transcript, read from Claude's own session file by the SDK's real reader. Only the file's
 * folder is faked (`CLAUDE_CONFIG_DIR`); the translation is the adapter's own.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSessionReader } from "../src/claude-sdk.ts";
import { claudeHistory, transcriptEvents, type SessionReader } from "../src/claude-transcript.ts";
import { annotationMessage } from "../src/chat-images.ts";
import { attachedImages, filesBlock, type SentFile } from "../src/chat-files.ts";
import { CLAUDE_IMAGES, userMessage } from "../src/claude-input.ts";
import type { ImageAttachment } from "../src/provider.ts";
import { claudeHome, projectFolder, sessionLines } from "./claude-sessions.ts";
import { sdk } from "./fake-query.ts";

/** A page annotated for STORY-76's prompts, at `url`. */
const page = (url: string) => ({
  kind: "elements" as const,
  url,
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  elements: [{ selector: "h1", tag: "h1", role: null, box: null, snippet: "<h1>Plans</h1>", styles: {} }],
  region: null,
  consoleErrors: [],
  source: null,
});
/** Annotation `n`'s saved screenshot. */
const shot = (n: number): ImageAttachment => ({
  name: `annotation-${n}.png`,
  path: `/data/attachments/u/annotation-${n}.png`,
  mime: "image/png",
  bytes: 10,
  width: 10,
  height: 10,
  data: "AAAA",
});

let home: Awaited<ReturnType<typeof claudeHome>>;
let project: Awaited<ReturnType<typeof projectFolder>>;
let reader: SessionReader;

beforeAll(async () => {
  home = await claudeHome();
  project = await projectFolder();
  reader = await loadSessionReader();
});

afterAll(async () => {
  await project.dispose();
  await home.dispose();
});

describe("claudeHistory: a session file read back as chat events", () => {
  it("gives each prompt, reply, tool and result, and ends each turn", async () => {
    const session = await sessionLines(project.dir)
      .prompt("hello")
      .reply("m1", [sdk.text("Hi."), sdk.toolUse("t1", "Read", { file_path: "a.md" })])
      .toolResult("t1", "# A")
      .reply("m2", [sdk.text("It's A.")])
      .prompt("thanks")
      .reply("m3", [sdk.text("Any time.")])
      .write();
    expect(await claudeHistory(reader, session, project.dir)).toEqual([
      { type: "user", text: "hello" },
      { type: "text", block: "m1:0", delta: "Hi." },
      { type: "tool", id: "t1", name: "Read", input: { file_path: "a.md" } },
      expect.objectContaining({ type: "tool-result", id: "t1" }),
      { type: "text", block: "m2:0", delta: "It's A." },
      { type: "turn-end", outcome: "done" },
      { type: "user", text: "thanks" },
      { type: "text", block: "m3:0", delta: "Any time." },
      { type: "turn-end", outcome: "done" },
    ]);
  });

  it("skips a corrupt line and a torn last line", async () => {
    const session = await sessionLines(project.dir)
      .prompt("hello")
      .raw("{not json")
      .reply("m1", [sdk.text("Hi.")])
      .write('{"type":"user","message":{"role":"us');
    expect(await claudeHistory(reader, session, project.dir)).toEqual([
      { type: "user", text: "hello" },
      { type: "text", block: "m1:0", delta: "Hi." },
      { type: "turn-end", outcome: "done" },
    ]);
  });

  it("gives a prompt sent with images as its text, the images left out (STORY-76)", async () => {
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
    const session = await sessionLines(project.dir)
      .prompt([{ type: "text", text: "See annotation 1." }, image, image])
      .reply("m1", [sdk.text("Seen.")])
      .prompt([image])
      .reply("m2", [sdk.text("Only a picture.")])
      .write();
    const events = await claudeHistory(reader, session, project.dir);
    expect(events?.filter((e) => e.type === "user")).toEqual([{ type: "user", text: "See annotation 1." }]);
    expect(events?.filter((e) => e.type === "text").map((e) => e.type === "text" && e.delta)).toEqual([
      "Seen.",
      "Only a picture.",
    ]);
  });

  it("gives a prompt sent with annotations as its text and their summaries, never the details as text (STORY-76)", async () => {
    const sent = [
      { number: 1, comment: "Bigger", screenshot: shot(1).path, page: page("http://localhost:5173/") },
      { number: 2, comment: "Bolder", screenshot: shot(2).path, page: page("https://example.com/") },
    ];
    const message = annotationMessage(sent, [shot(1), shot(2)], CLAUDE_IMAGES);
    const content = (text: string) =>
      userMessage(text, null, message.attached, message.details ?? "").message.content as unknown[];
    const session = await sessionLines(project.dir)
      .prompt(content("Fix these."))
      .reply("m1", [sdk.text("Fixed.")])
      .prompt(content(""))
      .reply("m2", [sdk.text("Again.")])
      .write();
    const events = await claudeHistory(reader, session, project.dir);
    expect(events?.filter((e) => e.type === "user")).toEqual([
      { type: "user", text: "Fix these.", annotations: message.summaries },
      { type: "user", text: "", annotations: message.summaries },
    ]);
    expect(message.summaries.map((s) => s.text)).toEqual(["Plans", ""]);
  });

  it("gives a prompt sent with files as its text and its files, with annotations too, never the block as text (STORY-84)", async () => {
    const picture = { ...shot(3), name: "shot.png", path: "/data/attachments/a/shot.png" };
    const files: SentFile[] = [
      { name: "shot.png", path: picture.path, kind: "image", bytes: 10, image: picture },
      { name: "notes.md", path: "/data/attachments/b/notes.md", kind: "text", bytes: 4, image: null },
    ];
    const listed = files.map(({ name, path, kind }) => ({ name, path, kind }));
    const notes = annotationMessage(
      [{ number: 1, comment: "Bigger", screenshot: shot(1).path, page: page("http://localhost:5173/") }],
      [shot(1)],
      CLAUDE_IMAGES,
    );
    const content = (text: string, parts: (string | null)[]) =>
      userMessage(text, null, attachedImages(files), parts.filter((p) => p !== null).join("\n\n")).message
        .content as unknown[];
    const session = await sessionLines(project.dir)
      .prompt(content("Read these.", [filesBlock(files)]))
      .reply("m1", [sdk.text("Read.")])
      .prompt(content("", [filesBlock(files), notes.details]))
      .reply("m2", [sdk.text("Both.")])
      .write();
    const events = await claudeHistory(reader, session, project.dir);
    expect(events?.filter((e) => e.type === "user")).toEqual([
      { type: "user", text: "Read these.", attachments: listed },
      { type: "user", text: "", attachments: listed, annotations: notes.summaries },
    ]);
  });
  it("is null when Claude no longer has the session, or its project", async () => {
    expect(await claudeHistory(reader, randomUUID(), project.dir)).toBeNull();
    expect(await claudeHistory(reader, randomUUID(), `${project.dir}-gone`)).toBeNull();
  });
});

describe("transcriptEvents", () => {
  it("leaves out a subagent's messages, as the live stream does", () => {
    const main = { parent_tool_use_id: null };
    expect(
      transcriptEvents([
        { ...main, type: "user", message: { role: "user", content: [{ type: "text", text: "a" }, sdk.text("b")] } },
        { type: "assistant", parent_tool_use_id: "t1", message: { id: "s1", content: [sdk.text("sub")] } },
        { ...main, type: "assistant", message: { id: "m1", content: [sdk.text("done")] } },
      ]),
    ).toEqual([
      { type: "user", text: "a\nb" },
      { type: "text", block: "m1:0", delta: "done" },
      { type: "turn-end", outcome: "done" },
    ]);
  });

  it("is empty for a session with no messages", () => {
    expect(transcriptEvents([])).toEqual([]);
  });
});
