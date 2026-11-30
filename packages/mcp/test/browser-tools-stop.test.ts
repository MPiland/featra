/**
 * STORY-40, re-review of PR #99: a call the pane is still working on ends at once when the chat's browser tools are
 * switched off, for the chat or in Settings, and the pane is told to do no more of it. Over the real MCP process and the
 * real server; only the desktop host that drives the pane and the user's answers are stood in for.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BROWSER_AGENT_COPY, type Answers } from "@featra/work-format";
import { createProjectSwitches } from "@featra/server";
import { hungPane, nothing, open, pane, text } from "./browser-steps.ts";
import { CHAT, DIR, startHarness, type BrowserHarness, type Harness } from "./stdio-harness.ts";

let h: Harness | undefined;
let data: string | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
  if (data) await rm(data, { recursive: true, force: true });
  data = undefined;
});

const OFF = `Not done. ${BROWSER_AGENT_COPY.off}`;
const read = { name: "browser_read", arguments: { view: "text" } };

describe("browser tools: switched off while the pane works on a call", () => {
  it("for the chat: the call ends at once, its signal aborts, and the pane is told", async () => {
    const hung = hungPane();
    const offs: string[] = [];
    h = await startHarness({ drive: hung.drive, projectOn: true, off: (dir) => void offs.push(dir) });
    const call = (await h.connect()).callTool(read);
    await hung.driving;
    await h.bridge.browserTools(CHAT, false);
    const ended = await call;
    expect(ended.isError).toBe(true);
    expect(text(ended)).toBe(OFF);
    expect(hung.signals.map((s) => s.aborted)).toEqual([true]);
    expect(offs).toEqual([DIR]);
  });

  it("in Settings, for the project: the call ends the same way, over the real setting", async () => {
    data = await mkdtemp(join(tmpdir(), "featra-browser-stop-"));
    await createProjectSwitches(data).write(DIR, "browserTools", true);
    const hung = hungPane();
    const offs: string[] = [];
    h = await startHarness({ drive: hung.drive, dataDir: data, off: (dir) => void offs.push(dir) });
    const call = (await h.connect()).callTool(read);
    await hung.driving;
    // What Settings does: the desktop writes the project's switch, then tells the server its settings changed.
    await createProjectSwitches(data).write(DIR, "browserTools", false);
    await h.bridge.settingsSaved();
    const ended = await call;
    expect(text(ended)).toBe(OFF);
    expect(hung.signals.map((s) => s.aborted)).toEqual([true]);
    expect(offs).toEqual([DIR]);
  });

  it("a chat that never called the tools doesn't tell the pane anything", async () => {
    const offs: string[] = [];
    h = await startHarness({ drive: pane().drive, projectOn: true, off: (dir) => void offs.push(dir) });
    await h.bridge.browserTools(CHAT, false);
    await h.bridge.settingsSaved();
    expect(offs).toEqual([]);
  });
});

// Regression (STORY-40 final check): switched on again while the user held the pane, Hand back showed the agent off.
describe("browser tools: switched on again after they were switched off", () => {
  it("for the chat: the pane is told, so an off still waiting on it is dropped", async () => {
    const hung = hungPane();
    const offs: string[] = [];
    const ons: string[] = [];
    h = await startHarness({
      drive: hung.drive,
      projectOn: true,
      off: (dir) => void offs.push(dir),
      on: (dir) => void ons.push(dir),
    });
    const call = (await h.connect()).callTool(read);
    await hung.driving;
    await h.bridge.browserTools(CHAT, false);
    await call;
    await h.bridge.browserTools(CHAT, true);
    expect([offs, ons]).toEqual([[DIR], [DIR]]);
    // Told once: on again a second time has no off waiting.
    await h.bridge.browserTools(CHAT, true);
    expect(ons).toEqual([DIR]);
  });

  it("in Settings, for the project: the pane is told the same way", async () => {
    data = await mkdtemp(join(tmpdir(), "featra-browser-on-"));
    await createProjectSwitches(data).write(DIR, "browserTools", true);
    const hung = hungPane();
    const ons: string[] = [];
    h = await startHarness({ drive: hung.drive, dataDir: data, off: nothing, on: (dir) => void ons.push(dir) });
    const call = (await h.connect()).callTool(read);
    await hung.driving;
    await createProjectSwitches(data).write(DIR, "browserTools", false);
    await h.bridge.settingsSaved();
    await call;
    expect(ons).toEqual([]);
    await createProjectSwitches(data).write(DIR, "browserTools", true);
    await h.bridge.settingsSaved();
    expect(ons).toEqual([DIR]);
  });

  it("a chat whose tools were never switched off tells the pane nothing", async () => {
    const ons: string[] = [];
    h = await startHarness({ drive: pane().drive, projectOn: true, on: (dir) => void ons.push(dir) });
    await h.bridge.browserTools(CHAT, true);
    await h.bridge.settingsSaved();
    expect(ons).toEqual([]);
  });
});

describe("browser tools: while the user is asked about a host", () => {
  it("the pane isn't asked to do anything, so it keeps showing its page until the user answers", async () => {
    const { drive, asked } = pane();
    let answer: (label: string) => void = nothing;
    let reached = nothing;
    const waiting = new Promise<void>((resolve) => (reached = resolve));
    const people: BrowserHarness["answer"] = (request) =>
      new Promise((resolve) => {
        const question = request.questions[0]?.question ?? "";
        answer = (label) => resolve({ [question]: [label] } satisfies Answers);
        reached();
      });
    h = await startHarness({ drive, projectOn: true, answer: people });
    const call = (await h.connect()).callTool(open("https://example.com/"));
    await waiting;
    expect(asked).toEqual([]);
    answer("Don't allow");
    expect(text(await call)).toBe(BROWSER_AGENT_COPY.notAllowed("example.com"));
    expect(asked).toEqual([]);
  });
});
