import { isRecord } from "@featra/work-format/guards";
import { BROWSER_AGENT_COPY, type ElementTarget } from "@featra/work-format";
import { within, type Cdp } from "./page-world.ts";

/**
 * What an agent does in the Browser pane's page (STORY-40, ADR 0050), over the Chrome DevTools Protocol on the view's
 * `webContents.debugger`. The page's DOM is read from an isolated world of Featra's own, as Annotate reads it
 * (page-world.ts): it shares the DOM but none of the page's JavaScript, so the page can't change what Featra runs. The
 * accessibility tree is the renderer's own. Clicks and typing are input events the renderer gets as the user's are.
 * Everything read here is the page's word: the caller labels it as untrusted.
 */
export const AGENT_WORLD = "featra-agent";

/** How long one action may take: the page's own code may never return. */
export const ACT_MS = 5000;

const record = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {});
const valueOf = (v: unknown) => {
  const value = record(v).value;
  return typeof value === "string" ? value : "";
};

/** Roles that only group: their children are shown in their place. */
const GROUPING = new Set(["none", "generic", "presentation", "InlineTextBox", "LineBreak"]);
/** The deepest the tree is read. */
const MAX_DEPTH = 120;

/** An element's ref in a tree read: its node in the renderer, valid while the document is the one read. */
const refOf = (backendNodeId: number) => `e${backendNodeId}`;

/**
 * The accessibility tree as the agent reads it: one line per element, indented under its parent, with its role, ref
 * and name; text that only repeats its parent's name is left out.
 */
export function formatTree(raw: unknown): { content: string; refs: Set<string> } {
  const list: unknown = record(raw).nodes;
  const nodes = Array.isArray(list) ? list.map(record) : [];
  const byId = new Map(nodes.map((n) => [String(n.nodeId), n]));
  const lines: string[] = [];
  const refs = new Set<string>();
  const walk = (id: string, depth: number, parentName: string, seen: number) => {
    const n = byId.get(id);
    if (!n || seen > MAX_DEPTH) return;
    const role = valueOf(n.role);
    const name = valueOf(n.name).replace(/\s+/g, " ").trim();
    const text = role === "StaticText";
    const shown = n.ignored !== true && !GROUPING.has(role) && !(text && (!name || name === parentName));
    if (shown) {
      const indent = "  ".repeat(depth);
      const backend = typeof n.backendDOMNodeId === "number" ? n.backendDOMNodeId : null;
      if (text) lines.push(`${indent}- text ${JSON.stringify(name)}`);
      else {
        const ref = backend === null ? null : refOf(backend);
        if (ref) refs.add(ref);
        // The ref comes before the name: a name is the page's to write, `[ref=e12]` in it included.
        lines.push(`${indent}- ${role}${ref ? ` [ref=${ref}]` : ""}${name ? ` ${JSON.stringify(name)}` : ""}`);
      }
    }
    const children = Array.isArray(n.childIds) ? n.childIds : [];
    for (const child of children) walk(String(child), shown ? depth + 1 : depth, shown ? name : parentName, seen + 1);
  };
  const root = nodes.find((n) => n.parentId === undefined);
  if (root) walk(String(root.nodeId), 0, "", 0);
  return { content: lines.join("\n"), refs };
}

/** Selects what an element holds, so typing replaces it. Runs in Featra's world on the element. */
const SELECT_ALL = `function () {
  if (typeof this.select === "function") return this.select();
  const range = document.createRange();
  range.selectNodeContents(this);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}`;

const key = (name: string, code: number, text?: string) =>
  ({ key: name, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) }) as const;

/** The user took the pane partway through an action: what was left of it wasn't done. */
export class PausedError extends Error {
  constructor() {
    super("Paused by the user.");
  }
}

/** The call was cancelled (the server stopped waiting, or the chat's tools were switched off): nothing more is done. */
export class CancelledError extends Error {
  constructor() {
    super(BROWSER_AGENT_COPY.cancelled);
  }
}

/** What the page's driver tells it: the document it shows, and whether the user has taken the pane. */
export interface AgentPageGate {
  /** The document the page has loaded, counted on each navigation: Featra's world is made once per document. */
  generation: () => number;
  /** The user has the pane: no more input is sent. */
  paused: () => boolean;
  /** Input of the agent's own is being sent, so the input events it makes don't pause it. */
  acting: (on: boolean) => void;
  /** The call under way was cancelled: no more commands are sent. */
  cancelled: () => boolean;
}

const NO_GATE: AgentPageGate = { generation: () => 0, paused: () => false, acting: () => {}, cancelled: () => false };

/** One action's way to the page: each command checks the action is still wanted before it is sent. */
interface Step {
  send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** Input sent as the user's would be: never once the user has the pane, and known as the agent's own while it goes. */
  input: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

/** The middle of the element, scrolled into view, in the page's CSS px. */
async function middle(c: Step, backendNodeId: number): Promise<{ x: number; y: number }> {
  await c.send("DOM.scrollIntoViewIfNeeded", { backendNodeId });
  const quads = (await c.send("DOM.getContentQuads", { backendNodeId })).quads;
  const first: unknown = Array.isArray(quads) ? quads[0] : null;
  const q = Array.isArray(first) ? first.filter((n): n is number => typeof n === "number") : [];
  if (q.length !== 8) throw new Error("The element isn't shown.");
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0, x4 = 0, y4 = 0] = q;
  return { x: (x1 + x2 + x3 + x4) / 4, y: (y1 + y2 + y3 + y4) / 4 };
}

/** Presses and lets go of a key, as the user's typing would. */
async function press(c: Step, k: ReturnType<typeof key>) {
  await c.input("Input.dispatchKeyEvent", { type: k.text ? "keyDown" : "rawKeyDown", ...k });
  await c.input("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: k.key,
    code: k.code,
    windowsVirtualKeyCode: k.windowsVirtualKeyCode,
  });
}

export function createAgentPage(dbg: Cdp, gate: AgentPageGate = NO_GATE, actMs = ACT_MS) {
  let enabled = false;
  let made: { generation: number; id: number } | null = null;
  dbg.on("detach", () => {
    enabled = false;
    made = null;
  });

  async function ready(c: Step) {
    if (!dbg.isAttached()) dbg.attach("1.3");
    if (enabled) return;
    await c.send("DOM.enable");
    await c.send("Accessibility.enable");
    enabled = true;
  }

  /** A context of Featra's world in the page's main frame: made once for each document the page loads. */
  async function world(c: Step): Promise<number> {
    const generation = gate.generation();
    if (made?.generation === generation) return made.id;
    const frameId = record(record((await c.send("Page.getFrameTree")).frameTree).frame).id;
    const created = await c.send("Page.createIsolatedWorld", { frameId, worldName: AGENT_WORLD });
    if (typeof created.executionContextId !== "number") throw new Error("The page has no frame to read.");
    made = { generation, id: created.executionContextId };
    return made.id;
  }

  /** The element `target` names, by its node in the renderer; null when none matches. */
  async function nodeOf(c: Step, target: ElementTarget): Promise<number | null> {
    if ("ref" in target) return Number(/^e(\d+)$/.exec(target.ref)?.[1] ?? NaN) || null;
    const found = await c.send("Runtime.evaluate", {
      expression: `document.querySelector(${JSON.stringify(target.selector)})`,
      contextId: await world(c),
    });
    const objectId = record(found.result).objectId;
    if (found.exceptionDetails || typeof objectId !== "string") return null;
    const node = record((await c.send("DOM.describeNode", { objectId })).node).backendNodeId;
    return typeof node === "number" ? node : null;
  }

  /**
   * One action, whole, within its time: attaching, Featra's world and every command. A page whose code never returns
   * (a `while (true)`, an `alert()`) fails the action (`TimedOut`) and leaves the pane free for the next. Once it has
   * failed, timed out or been cancelled, a command it still had to send isn't sent: what was left isn't done later.
   * A failed command may mean the world's context is gone, so the next action makes it again.
   */
  function timed<T>(action: (c: Step) => Promise<T>): Promise<T> {
    let over = false;
    const send: Step["send"] = async (method, params) => {
      if (over || gate.cancelled()) throw new CancelledError();
      return record(await dbg.sendCommand(method, params));
    };
    const input: Step["input"] = async (method, params) => {
      if (gate.paused()) throw new PausedError();
      if (over || gate.cancelled()) throw new CancelledError();
      gate.acting(true);
      try {
        return record(await dbg.sendCommand(method, params));
      } finally {
        gate.acting(false);
      }
    };
    const c = { send, input };
    const run = async () => {
      await ready(c);
      return action(c);
    };
    return within(run(), actMs)
      .catch((err: unknown) => {
        made = null;
        throw err;
      })
      .finally(() => {
        over = true;
      });
  }

  return {
    /** The page's text as the user sees it. */
    text: (): Promise<string> =>
      timed(async (c) => {
        const read = await c.send("Runtime.evaluate", {
          expression: "document.body ? document.body.innerText : ''",
          contextId: await world(c),
          returnByValue: true,
        });
        const value = record(read.result).value;
        return typeof value === "string" ? value : "";
      }),
    /** The accessibility tree, and the refs it gave. */
    tree: (): Promise<{ content: string; refs: Set<string> }> =>
      timed(async (c) => formatTree(await c.send("Accessibility.getFullAXTree"))),
    /** Clicks the element; false when none matches or it isn't shown. */
    click: (target: ElementTarget): Promise<boolean> =>
      timed(async (c) => {
        const node = await nodeOf(c, target);
        if (node === null) return false;
        const { x, y } = await middle(c, node);
        await c.input("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        for (const type of ["mousePressed", "mouseReleased"])
          await c.input("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        return true;
      }),
    /** Replaces what the element holds with `text`, then presses Enter when `submit`; false when none matches. */
    type: (target: ElementTarget, text: string, submit: boolean): Promise<boolean> =>
      timed(async (c) => {
        const node = await nodeOf(c, target);
        if (node === null) return false;
        await c.send("DOM.focus", { backendNodeId: node });
        const object = record(
          (await c.send("DOM.resolveNode", { backendNodeId: node, executionContextId: await world(c) })).object,
        );
        if (typeof object.objectId === "string")
          await c.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: SELECT_ALL });
        if (text) await c.input("Input.insertText", { text });
        else await press(c, key("Backspace", 8));
        if (submit) await press(c, key("Enter", 13, "\r"));
        return true;
      }),
    /** A PNG of what the pane shows, base64. */
    screenshot: (): Promise<string> =>
      timed(async (c) => {
        const shot = await c.send("Page.captureScreenshot", { format: "png" });
        if (typeof shot.data !== "string" || !shot.data) throw new Error("The page gave no screenshot.");
        return shot.data;
      }),
  };
}

export type AgentPage = ReturnType<typeof createAgentPage>;
