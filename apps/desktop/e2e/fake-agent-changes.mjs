/**
 * STORY-26: the story's agent changing its folder while the user watches, in fake-agent-sdk.mjs. A story's session has no
 * message box (ADR 0026), so its next turns come from the Dev Lead, as in the app: each time the story's agent ends a
 * turn, Featra tells the Dev Lead, which answers with the Featra MCP's message_session (ADR 0028).
 *
 * - With FEATRA_E2E_LEAD_ORDERS naming a file, the Dev Lead's turn on a notice waits for the file's next whole line, one
 *   for each notice, and sends it to the story. The line "done" ends it. So the test says when the agent goes on.
 * - "write_file <path> <lines> [<above>]" from the Dev Lead writes a file of that many numbered lines ("line 1", ...),
 *   below <above> lines of its own ("new 1", ...), in the folder the session works in, as an agent's Write tool would.
 *   Nothing is committed. The reply says the file's name.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { callTool } from "./fake-agent-mcp-turns.mjs";

/** What Featra puts before a message_session's text (`leadMessage` in work-format). */
const FROM_LEAD = "Message from the Dev Lead:\n\n";

/** The `write_file` the Dev Lead's message `text` asks for, without Featra's label; null when it is another message. */
export const writeFileAsked = (text) =>
  text.startsWith(`${FROM_LEAD}write_file `) ? text.slice(FROM_LEAD.length) : null;

/** How many comments on changed lines the message has (STORY-101), from the block the server writes them in. */
export const commentCount = (text) =>
  /^Comments the user made on lines/m.test(text) ? (text.match(/^\s+"lines": "/gm) ?? []).length : 0;

const numbered = (word, n) => Array.from({ length: Number(n) }, (_, i) => `${word} ${i + 1}\n`).join("");

export function* writeFileTurn(h, options, asked) {
  const [, path, lines, above = 0] = asked.split(" ");
  writeFileSync(join(options.cwd, path), numbered("new", above) + numbered("line", lines));
  yield* h.say(`Wrote ${path}.`);
  yield h.success(`Wrote ${path}.`);
}

/** The orders sent so far. */
let given = 0;

/** The file's next whole line, once it is there; null when the turn is ended first. */
async function nextOrder(file, signal) {
  while (!signal.aborted) {
    const orders = existsSync(file) ? readFileSync(file, "utf8").split("\n").slice(0, -1) : [];
    if (orders.length > given) return orders[given++];
    await pause(50);
  }
  return null;
}

/** The Dev Lead's turn on a notice that the story's agent ended a turn: tells it what to do next. */
export async function* orderTurn(h, options, notice, signal) {
  const text = await nextOrder(process.env.FEATRA_E2E_LEAD_ORDERS, signal);
  const spec = options.mcpServers?.featra;
  if (text === null || text === "done" || !spec) {
    yield* h.say(spec ? "Nothing more to do." : "No Featra MCP.");
    yield h.success("Done.");
    return;
  }
  yield* callTool(h, spec, "message_session", { story: /STORY-\d+/.exec(notice)?.[0], text });
}
