import { isRecord } from "@featra/work-format/guards";
import type { ElementTarget } from "@featra/work-format";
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
 * The accessibility tree as the agent reads it: one line per element, indented under its parent, with its role, name
 * and ref; text that only repeats its parent's name is left out.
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
        lines.push(`${indent}- ${role}${name ? ` ${JSON.stringify(name)}` : ""}${ref ? ` [ref=${ref}]` : ""}`);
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

export function createAgentPage(dbg: Cdp) {
  const send = async (method: string, params?: Record<string, unknown>) =>
    record(await dbg.sendCommand(method, params));
  let enabled = false;
  async function ready() {
    if (!dbg.isAttached()) dbg.attach("1.3");
    if (enabled) return;
    await send("DOM.enable");
    await send("Accessibility.enable");
    enabled = true;
  }
  dbg.on("detach", () => void (enabled = false));

  /** A context of Featra's world in the page's main frame, made for this call. */
  async function world(): Promise<number> {
    const frameId = record(record((await send("Page.getFrameTree")).frameTree).frame).id;
    const made = await send("Page.createIsolatedWorld", { frameId, worldName: AGENT_WORLD });
    if (typeof made.executionContextId !== "number") throw new Error("The page has no frame to read.");
    return made.executionContextId;
  }

  /** The element `target` names, by its node in the renderer; null when none matches. */
  async function nodeOf(target: ElementTarget): Promise<number | null> {
    if ("ref" in target) return Number(/^e(\d+)$/.exec(target.ref)?.[1] ?? NaN) || null;
    const found = await send("Runtime.evaluate", {
      expression: `document.querySelector(${JSON.stringify(target.selector)})`,
      contextId: await world(),
    });
    const objectId = record(found.result).objectId;
    if (found.exceptionDetails || typeof objectId !== "string") return null;
    const node = record((await send("DOM.describeNode", { objectId })).node).backendNodeId;
    return typeof node === "number" ? node : null;
  }

  /** The middle of the element, scrolled into view, in the page's CSS px. */
  async function middle(backendNodeId: number): Promise<{ x: number; y: number }> {
    await send("DOM.scrollIntoViewIfNeeded", { backendNodeId });
    const quads = (await send("DOM.getContentQuads", { backendNodeId })).quads;
    const first: unknown = Array.isArray(quads) ? quads[0] : null;
    const q = Array.isArray(first) ? first.filter((n): n is number => typeof n === "number") : [];
    if (q.length !== 8) throw new Error("The element isn't shown.");
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0, x4 = 0, y4 = 0] = q;
    return { x: (x1 + x2 + x3 + x4) / 4, y: (y1 + y2 + y3 + y4) / 4 };
  }

  const press = async (k: ReturnType<typeof key>) => {
    await send("Input.dispatchKeyEvent", { type: k.text ? "keyDown" : "rawKeyDown", ...k });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: k.key,
      code: k.code,
      windowsVirtualKeyCode: k.windowsVirtualKeyCode,
    });
  };

  return {
    /** The page's text as the user sees it. */
    async text(): Promise<string> {
      await ready();
      const read = await within(
        send("Runtime.evaluate", {
          expression: "document.body ? document.body.innerText : ''",
          contextId: await world(),
          returnByValue: true,
        }),
        ACT_MS,
      );
      const value = record(read.result).value;
      return typeof value === "string" ? value : "";
    },
    /** The accessibility tree, and the refs it gave. */
    async tree(): Promise<{ content: string; refs: Set<string> }> {
      await ready();
      return formatTree(await within(send("Accessibility.getFullAXTree"), ACT_MS));
    },
    /** Clicks the element; false when none matches or it isn't shown. */
    async click(target: ElementTarget): Promise<boolean> {
      await ready();
      return within(
        (async () => {
          const node = await nodeOf(target);
          if (node === null) return false;
          const { x, y } = await middle(node);
          await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
          for (const type of ["mousePressed", "mouseReleased"])
            await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
          return true;
        })(),
        ACT_MS,
      );
    },
    /** Replaces what the element holds with `text`, then presses Enter when `submit`; false when none matches. */
    async type(target: ElementTarget, text: string, submit: boolean): Promise<boolean> {
      await ready();
      return within(
        (async () => {
          const node = await nodeOf(target);
          if (node === null) return false;
          await send("DOM.focus", { backendNodeId: node });
          const object = record(
            (await send("DOM.resolveNode", { backendNodeId: node, executionContextId: await world() })).object,
          );
          if (typeof object.objectId === "string")
            await send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: SELECT_ALL });
          if (text) await send("Input.insertText", { text });
          else await press(key("Backspace", 8));
          if (submit) await press(key("Enter", 13, "\r"));
          return true;
        })(),
        ACT_MS,
      );
    },
    /** A PNG of what the pane shows, base64. */
    async screenshot(): Promise<string> {
      await ready();
      const shot = await within(send("Page.captureScreenshot", { format: "png" }), ACT_MS);
      if (typeof shot.data !== "string" || !shot.data) throw new Error("The page gave no screenshot.");
      return shot.data;
    },
  };
}

export type AgentPage = ReturnType<typeof createAgentPage>;
