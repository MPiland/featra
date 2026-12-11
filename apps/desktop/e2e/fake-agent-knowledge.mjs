/**
 * The hand-in turn of fake-agent-sdk.mjs (STORY-97), through the Featra MCP's real hand_in_knowledge and update_card
 * tools; only the agent is faked. With FEATRA_E2E_REPORT=knowledge, a story session's first turn hands in a note, a
 * term and a decision that supersedes one, then moves its story to Acceptance, as the hand-in rule tells it to.
 */
import { callMcpTool } from "./fake-mcp-client.mjs";

/** The changes the story hands in: what the journey looks for in the Accept view and on the branch. */
const HANDED_IN = [
  { kind: "note", topic: "Unit suites", note: "Run them one at a time." },
  { kind: "term", term: "Hand-in", definition: "What a story's session learned, handed in when it finishes." },
  {
    kind: "decision",
    decision: "Keep hand-ins on the card",
    why: "They travel with the story's branch.",
    rejected: [],
    // The project's decisions.md has this one (knowledge-hand-in.spec.ts): the new decision replaces it.
    supersedes: "Keep hand-ins in a side file",
  },
];

/** Calls the Featra MCP's `tool` with `input` as an agent does; what it answered. */
async function* call(h, spec, tool, input) {
  const id = `toolu_mcp_${h.next()}`;
  yield h.assistant(`msg_${h.next()}`, [{ type: "tool_use", id, name: `mcp__featra__${tool}`, input }]);
  const result = await callMcpTool(spec, tool, input);
  yield h.toolResult(id, result.text, result.isError);
  return result;
}

export async function* knowledgeTurn(h, options) {
  const spec = options.mcpServers?.featra;
  if (!spec) {
    yield* h.say("No Featra MCP.");
    yield h.success("No Featra MCP.");
    return;
  }
  const handed = yield* call(h, spec, "hand_in_knowledge", { changes: HANDED_IN });
  const moved = yield* call(h, spec, "update_card", { stage: "Acceptance", note: "Handed in." });
  yield* h.say(`Tool said: ${handed.text} Then: ${moved.text}`);
  yield h.success("Done.");
}
