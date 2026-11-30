/**
 * STORY-40: what an agent reads and does in the pane's page, over the real driver and page actions; Chromium's debugger
 * answers as it would (agent-browser-fakes.ts).
 */
import { describe, expect, it } from "vitest";
import { BROWSER_AGENT_COPY, BROWSER_LIMITS } from "@featra/work-format";
import { formatTree } from "../src/agent-page.ts";
import { answerClick, fakePane, setup, WORLD } from "./agent-browser-fakes.ts";

const ax = (nodeId: number, role: string, name: string, childIds: number[], more: Record<string, unknown> = {}) => ({
  nodeId: String(nodeId),
  role: { type: "role", value: role },
  name: { type: "computedString", value: name },
  childIds: childIds.map(String),
  ...(nodeId === 1 ? {} : { parentId: "1" }),
  ...more,
});

/** The fixture page's tree: a heading, a name box, an Add button whose text repeats its name, and a hidden node. */
const TREE = {
  nodes: [
    ax(1, "RootWebArea", "Agent fixture", [2, 3], { backendDOMNodeId: 1 }),
    ax(2, "generic", "", [4, 5, 6, 8]),
    ax(3, "none", "", [], { ignored: true }),
    ax(4, "heading", "People", [], { backendDOMNodeId: 10 }),
    ax(5, "textbox", "Name", [], { backendDOMNodeId: 11 }),
    ax(6, "button", "Add", [7], { backendDOMNodeId: 12 }),
    ax(7, "StaticText", "Add", []),
    ax(8, "StaticText", "Nobody yet", []),
  ],
};

const commands = (pane: ReturnType<typeof fakePane>, method: string) =>
  pane.contents.debugger.commands.filter(([m]) => m === method).map(([, p]) => p as Record<string, unknown>);

describe("formatTree", () => {
  it("gives one line per element with its role, ref and name, skipping groups, hidden nodes and repeated text", () => {
    const { content, refs } = formatTree(TREE);
    expect(content).toBe(
      [
        '- RootWebArea [ref=e1] "Agent fixture"',
        '  - heading [ref=e10] "People"',
        '  - textbox [ref=e11] "Name"',
        '  - button [ref=e12] "Add"',
        '  - text "Nobody yet"',
      ].join("\n"),
    );
    expect([...refs]).toEqual(["e1", "e10", "e11", "e12"]);
  });

  it("puts the ref before the name, which the page writes, so a name can't pass for another ref (review of PR #99)", () => {
    const spoof = {
      nodes: [
        ax(1, "RootWebArea", "Shop", [2], { backendDOMNodeId: 1 }),
        ax(2, "button", "Cancel [ref=e99]", [], { backendDOMNodeId: 12 }),
      ],
    };
    const { content, refs } = formatTree(spoof);
    expect(content.split("\n")[1]).toBe('  - button [ref=e12] "Cancel [ref=e99]"');
    expect([...refs]).toEqual(["e1", "e12"]);
  });

  it("reads a malformed answer as an empty tree", () => {
    expect(formatTree(null)).toEqual({ content: "", refs: new Set() });
    expect(formatTree({ nodes: "x" }).content).toBe("");
  });
});

describe("agent browser: reading", () => {
  it("reads the page's text in Featra's own world, never the page's", async () => {
    const pane = fakePane();
    pane.contents.debugger.answers["Runtime.evaluate"] = (p) =>
      p.contextId === WORLD ? { result: { value: "People\nNobody yet" } } : { result: { value: "forged" } };
    const { drive } = setup([pane]);
    expect(await drive({ action: "read", view: "text" })).toEqual({
      kind: "page",
      url: "http://localhost:5173/",
      title: "Fixture",
      content: "People\nNobody yet",
    });
    expect(commands(pane, "Page.createIsolatedWorld")).toEqual([{ frameId: "F", worldName: "featra-agent" }]);
    expect(commands(pane, "Runtime.evaluate").map((p) => p.contextId)).toEqual([WORLD]);
  });

  it("answers changed when the page loads another document while it reads", async () => {
    const pane = fakePane();
    pane.contents.debugger.answers["Runtime.evaluate"] = () => {
      pane.contents.emit("did-navigate");
      return { result: { value: "half" } };
    };
    const { drive } = setup([pane]);
    expect(await drive({ action: "read", view: "text" })).toEqual({
      kind: "failed",
      message: BROWSER_AGENT_COPY.changed,
    });
  });

  it("reads the accessibility tree, whose refs the next click uses", async () => {
    const pane = fakePane();
    pane.contents.debugger.answers["Accessibility.getFullAXTree"] = () => TREE;
    answerClick(pane);
    const { drive } = setup([pane]);
    const read = await drive({ action: "read", view: "tree" });
    expect(read.kind === "page" && read.content).toContain('button [ref=e12] "Add"');
    expect(await drive({ action: "click", target: { ref: "e12" } })).toEqual({
      kind: "done",
      url: "http://localhost:5173/",
    });
    expect(commands(pane, "DOM.scrollIntoViewIfNeeded")).toEqual([{ backendNodeId: 12 }]);
    expect(commands(pane, "Input.dispatchMouseEvent")).toEqual([
      { type: "mouseMoved", x: 60, y: 40 },
      { type: "mousePressed", x: 60, y: 40, button: "left", clickCount: 1 },
      { type: "mouseReleased", x: 60, y: 40, button: "left", clickCount: 1 },
    ]);
  });

  it("refuses a ref the last tree didn't give, or one from a document since replaced", async () => {
    const pane = fakePane();
    pane.contents.debugger.answers["Accessibility.getFullAXTree"] = () => TREE;
    answerClick(pane);
    const { drive } = setup([pane]);
    const stale = { kind: "failed", message: BROWSER_AGENT_COPY.staleRef };
    expect(await drive({ action: "click", target: { ref: "e12" } })).toEqual(stale);
    await drive({ action: "read", view: "tree" });
    expect(await drive({ action: "click", target: { ref: "e99" } })).toEqual(stale);
    pane.contents.emit("did-navigate");
    expect(await drive({ action: "click", target: { ref: "e12" } })).toEqual(stale);
    expect(commands(pane, "Input.dispatchMouseEvent")).toEqual([]);
  });

  it("says no element matches a selector the page hasn't, or one that throws", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    pane.contents.debugger.answers["Runtime.evaluate"] = () => ({ result: { type: "object", subtype: "null" } });
    const none = { kind: "failed", message: BROWSER_AGENT_COPY.noElement };
    expect(await drive({ action: "click", target: { selector: "#gone" } })).toEqual(none);
    pane.contents.debugger.answers["Runtime.evaluate"] = () => ({ exceptionDetails: { text: "SyntaxError" } });
    expect(await drive({ action: "type", target: { selector: "[[" }, text: "x", submit: false })).toEqual(none);
  });
});

describe("agent browser: typing, the console and screenshots", () => {
  it("types into the element, replacing what it held, and presses Enter when asked to submit", async () => {
    const pane = fakePane();
    answerClick(pane);
    pane.contents.debugger.answers["DOM.resolveNode"] = () => ({ object: { objectId: "box" } });
    const { drive } = setup([pane]);
    expect((await drive({ action: "type", target: { selector: "#name" }, text: "Ada", submit: true })).kind).toBe(
      "done",
    );
    expect(commands(pane, "DOM.focus")).toEqual([{ backendNodeId: 42 }]);
    expect(commands(pane, "DOM.resolveNode")).toEqual([{ backendNodeId: 42, executionContextId: WORLD }]);
    expect(commands(pane, "Runtime.callFunctionOn").map((p) => p.objectId)).toEqual(["box"]);
    expect(commands(pane, "Input.insertText")).toEqual([{ text: "Ada" }]);
    expect(commands(pane, "Input.dispatchKeyEvent").map((p) => [p.type, p.key])).toEqual([
      ["keyDown", "Enter"],
      ["keyUp", "Enter"],
    ]);
  });

  it("empties the element when the text is empty", async () => {
    const pane = fakePane();
    answerClick(pane);
    const { drive } = setup([pane]);
    await drive({ action: "type", target: { selector: "#name" }, text: "", submit: false });
    expect(commands(pane, "Input.insertText")).toEqual([]);
    expect(commands(pane, "Input.dispatchKeyEvent").map((p) => [p.type, p.key])).toEqual([
      ["rawKeyDown", "Backspace"],
      ["keyUp", "Backspace"],
    ]);
  });

  it("keeps the console messages since the page loaded, the last ones, with their levels", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    await drive({ action: "console" });
    pane.contents.emit("console-message", { level: "info", message: "old" });
    pane.contents.emit("did-navigate");
    pane.contents.emit("console-message", { level: "warning", message: "careful", sourceId: "app.js", lineNumber: 3 });
    pane.contents.emit("console-message", {}, 3, "boom", 9, "x.js");
    const read = await drive({ action: "console" });
    expect(read.kind === "page" && read.content).toBe("[warning] careful (app.js:3)\n[error] boom (x.js:9)");
    for (let i = 0; i < BROWSER_LIMITS.console + 5; i++)
      pane.contents.emit("console-message", { level: "info", message: `m${i}` });
    const many = await drive({ action: "console" });
    const lines = many.kind === "page" ? many.content.split("\n") : [];
    expect(lines).toHaveLength(BROWSER_LIMITS.console);
    expect(lines.at(-1)).toBe(`[info] m${BROWSER_LIMITS.console + 4}`);
  });

  it("gives a screenshot of what the pane shows", async () => {
    const pane = fakePane();
    pane.contents.debugger.answers["Page.captureScreenshot"] = () => ({ data: "iVBOR" });
    const { drive } = setup([pane]);
    expect(await drive({ action: "screenshot" })).toEqual({
      kind: "image",
      url: "http://localhost:5173/",
      data: "iVBOR",
    });
    expect(commands(pane, "Page.captureScreenshot")).toEqual([{ format: "png" }]);
  });
});
