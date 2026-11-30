/**
 * STORY-40: the scripted turns of fake-agent-sdk.mjs that drive the Browser pane through the Featra MCP's browser tools,
 * as an agent would. The tool calls are real; only the agent is faked. The message says what to do:
 *
 * - "drive_browser open <url>": opens <url>, reads its accessibility tree, types "Ada" into the Name box by its ref,
 *   clicks Add by its ref, and reads the page's text.
 * - "drive_browser read": reads the page's text.
 * - "drive_browser away <url>": opens <url>, a host the user hasn't allowed.
 * - "drive_browser hold" (STORY-83): reads the page's text, asks the user "Go on?" (an AskUserQuestion, through
 *   canUseTool) and waits on the answer, then reads the page's text again: two calls in one turn, the turn going on
 *   between them.
 *
 * Each turn ends by saying what the last tool answered: "Browser said: ...".
 */
import { callMcpTool } from "./fake-mcp-client.mjs";

/** Calls the Featra MCP's browser `tool` with `input`, as the agent's host does, and returns what it answered. */
async function* callBrowser(h, spec, tool, input) {
  const { assistant, toolResult, next } = h;
  const id = `toolu_browser_${next()}`;
  yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: `mcp__featra__${tool}`, input }]);
  const result = await callMcpTool(spec, tool, input);
  yield toolResult(id, result.text, result.isError);
  return result;
}

/** The ref the tree gives the element with `role` and `name`. */
const refOf = (tree, role, name) => new RegExp(`${role} \\[ref=(e\\d+)\\] "${name}"`).exec(tree)?.[1] ?? "e0";

const HOLD_QUESTION = {
  question: "Go on?",
  header: "Go on",
  options: [
    { label: "Yes", description: "Read the page again" },
    { label: "No", description: "Read it anyway" },
  ],
  multiSelect: false,
};

/** An AskUserQuestion the turn waits on, between its browser calls. */
async function* askGoOn(h, options, signal) {
  const { assistant, toolResult, next, seq } = h;
  const id = `toolu_ask_${next()}`;
  const input = { questions: [HOLD_QUESTION] };
  yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: "AskUserQuestion", input }]);
  const decision = await options.canUseTool("AskUserQuestion", input, {
    signal,
    toolUseID: id,
    requestId: `request_${seq()}`,
  });
  yield toolResult(id, decision.behavior === "allow" ? "Go on" : decision.message, decision.behavior !== "allow");
}

export async function* browserTurn(h, options, said, signal) {
  const spec = options.mcpServers?.featra;
  const [, action, url] = said.trim().split(/\s+/);
  let last = { text: "No Featra MCP." };
  if (spec && action === "open") {
    last = yield* callBrowser(h, spec, "browser_open", { url });
    if (!last.isError && last.text.startsWith("Done.")) {
      const tree = yield* callBrowser(h, spec, "browser_read", { view: "tree" });
      const name = refOf(tree.text, "textbox", "Name");
      const add = refOf(tree.text, "button", "Add");
      yield* callBrowser(h, spec, "browser_type", { ref: name, text: "Ada" });
      yield* callBrowser(h, spec, "browser_click", { ref: add });
      last = yield* callBrowser(h, spec, "browser_read", { view: "text" });
    }
  } else if (spec && action === "read") {
    last = yield* callBrowser(h, spec, "browser_read", { view: "text" });
  } else if (spec && action === "hold") {
    yield* callBrowser(h, spec, "browser_read", { view: "text" });
    yield* askGoOn(h, options, signal);
    last = yield* callBrowser(h, spec, "browser_read", { view: "text" });
  } else if (spec && action === "away") {
    last = yield* callBrowser(h, spec, "browser_open", { url });
  }
  // On one line, so the chat shows the reply, fenced page content and all, as one paragraph.
  const reply = `Browser said: ${last.text.replace(/\s+/g, " ")}`;
  yield* h.say(reply);
  yield h.success(reply);
}
