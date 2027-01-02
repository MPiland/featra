/**
 * The Agent SDK's `query`, faked for E2E runs (ADR 0013: the agent is faked at the SDK boundary, since CI has no
 * `claude` login). The server loads it through FEATRA_E2E_AGENT_SDK. Each user message picks a scripted reply by its
 * text; FEATRA_E2E_AGENT_LOG, when set, gets one JSON line per query with the options Featra passed.
 *
 * - "tool": a Read that runs, then a Bash `npm test` that needs approval, so it goes to canUseTool and waits on the
 *   user's answer. "twice" in the text asks for a second, identical Bash call after it.
 * - "question": an AskUserQuestion call (a choice of one and a choice of several), asked through canUseTool; its result
 *   is the answers the user gave, as Claude hands them to the agent, and the reply says them back. "one question"
 *   asks the choice of one alone (STORY-86).
 * - "decide", "draft" and "report" are in fake-agent-mcp-turns.mjs.
 * - "plain words ..." (STORY-81): tool calls and a reply carrying front matter, a session id and machine paths
 *   (fake-agent-plain.mjs).
 * - "drive_browser ..." (STORY-40) drives the Browser pane through the Featra MCP's browser tools (fake-agent-browser.mjs).
 * - "decide": starts the Featra MCP from options.mcpServers over stdio, as Claude does, and calls its log_decision tool
 *   (STORY-47). Without the MCP (it is off in the project) the reply says so. The tool call is real; only the agent is
 *   faked.
 * - "draft": calls the Featra MCP's draft_cards tool (STORY-8) to draft a feature with two stories. With "again" in the
 *   text it calls it a second time, giving back the IDs the first answer named, with the first story changed.
 * - "report" (STORY-10): only with FEATRA_E2E_REPORT set, for a story session's first message ("You are working on
 *   STORY-N"). Writes a small evidence file into the story's folder in its worktree, then calls the Featra MCP's
 *   update_card tool: ticks the drafted task and criterion with that evidence, adds a task, moves the story to In
 *   Review and notes it. The tool call is real; only the agent is faked. "evidence": fake-agent-evidence.mjs; "proof":
 *   fake-agent-proof.mjs; "design" and "design-plain": fake-agent-design.mjs; "knowledge" (STORY-97): hands in
 *   knowledge changes through hand_in_knowledge, then moves the story to Acceptance, in fake-agent-knowledge.mjs.
 * - "design findings STORY-N" and "design clear STORY-N" (STORY-73): the Dev Lead's design review of STORY-N's
 *   screenshots through update_card, in fake-agent-design.mjs.
 * - "subagent" (STORY-55): the agent spawns a background subagent (an Agent call, `task_started`, and the subagent's own
 *   messages, tagged as the SDK tags them). The subagent says something, then asks to run a Bash `npm test` through
 *   canUseTool as itself (`agentID`), and when that is answered says more and waits for `stopTask`, which ends it with
 *   a stopped `task_notification`; the session's turn then finishes.
 * - The Tester's first message (STORY-93): saves one scenario per story in it through the Featra MCP's save_scenarios
 *   (fake-agent-turns.mjs); the reply says the call's result.
 * - A UAT run's messages (STORY-95, fake-agent-turns.mjs): the Dev Lead's "UAT failures for ..." puts each failure on
 *   the story it came from through route_failure; its "UAT feedback on ..." adds the feedback to the roadmap through
 *   route_feedback; and a follow-up Tester's "Mark the UAT scenarios affected ..." marks the first passed scenario
 *   affected through mark_affected.
 * - "report_bug" (STORY-13): calls the Featra MCP's report_bug tool with REPORTED_BUG (fake-agent-turns.mjs), blamed on
 *   FEAT-2. The call answers once the user is asked; the user places it in the chat.
 * - "request_action" (STORY-68): calls the Featra MCP's request_action tool with requestedAction() (fake-agent-turns.mjs)
 *   and waits for the user's answer; the reply says the call's result. Featra must never run its commands.
 * - "write_summary" (STORY-69): calls the Featra MCP's write_summary tool with WRITTEN_SUMMARY (fake-agent-turns.mjs),
 *   FEAT-2's summary for its review screen; the reply says the call's result.
 * - "mark_changes_handled" (STORY-71): calls the Featra MCP's mark_changes_handled tool with CHANGES_HANDLED
 *   (fake-agent-turns.mjs), the Dev Lead's reply to the changes asked on FEAT-2; the reply says the call's result.
 * - "slow": starts a reply and waits for interrupt().
 * - with FEATRA_E2E_STORY_TURN=slow, a story session's first message ("You are working on ...") is a slow turn that
 *   thinks first (STORY-53): it shows its thinking, then its reply, and waits for interrupt().
 * - a message with images (STORY-76: content blocks, text then base64 images): "Got N images.", whatever its text.
 *   With FEATRA_E2E_PROMPT_LOG set, each message's text blocks, joined, and its image count are appended to that file,
 *   one JSON line a message, so a journey can read what the agent was given.
 * - "write_file ..." from the Dev Lead (STORY-26): the story's agent writes a file in its folder. With
 *   FEATRA_E2E_LEAD_ORDERS set, the Dev Lead's turn on a notice sends the story that file's next line (fake-agent-changes.mjs).
 * - a message with comments on changed lines (STORY-101): "Got N comments."
 * - a message with attached files (STORY-84: an attachments block in its text) reads the files it lists at their paths,
 *   where the session's hooks allow Read without asking, and says what it got (fake-agent-files.mjs). Its prompt log line adds
 *   each image block's media type (`media`) and each file read (`read`).
 * - anything else: streams "You said: <text>".
 *
 * Every assistant message reports its token use as the SDK does, growing by a thousand per user message (the first turn
 * uses 1234 tokens, the second 2234), and each result names the model's window (200000), except for the model
 * "haiku", whose result names none (STORY-22: the meter then shows tokens without a total).
 *
 * With CLAUDE_CONFIG_DIR set (STORY-44), each turn is also written to a session file there, as Claude writes it, so
 * the SDK's real reader can read it back after a restart. A resumed session (`options.resume`) goes on in that file,
 * and its reply names the earlier prompts it kept: "You said: <text>, after: <earlier>".
 */
import { appendFileSync } from "node:fs";
import { browserTurn } from "./fake-agent-browser.mjs";
import { commentCount, orderTurn, writeFileAsked, writeFileTurn } from "./fake-agent-changes.mjs";
import { designLeadTurn, designStoryTurn } from "./fake-agent-design.mjs";
import { evidenceTurn } from "./fake-agent-evidence.mjs";
import { filesTurn, listedFiles, readListed } from "./fake-agent-files.mjs";
import { knowledgeTurn } from "./fake-agent-knowledge.mjs";
import { decideTurn, draftTurn, reportTurn } from "./fake-agent-mcp-turns.mjs";
import { plainTurn } from "./fake-agent-plain.mjs";
import { proofTurn } from "./fake-agent-proof.mjs";
import {
  followUpTurn,
  markChangesHandledTurn,
  questionTurn,
  reportBugTurn,
  requestActionTurn,
  routeFailuresTurn,
  routeFeedbackTurn,
  subagentTurn,
  testerTurn,
  writeSummaryTurn,
} from "./fake-agent-turns.mjs";
import { sessionLog } from "./fake-session-log.mjs";

const MAIN = { parent_tool_use_id: null };
let seq = 0;
/** The user messages answered so far, across agents: what the reported token use grows with. */
let turns = 0;
let sessionModel = "";

const start = (id) => ({ ...MAIN, type: "stream_event", event: { type: "message_start", message: { id } } });
const delta = (text) => ({
  ...MAIN,
  type: "stream_event",
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
});
const thinking = (text) => ({
  ...MAIN,
  type: "stream_event",
  event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: text } },
});
const assistant = (id, content) => ({
  ...MAIN,
  type: "assistant",
  message: { id, content, usage: { input_tokens: 1000 * turns, output_tokens: 234 } },
});
const toolResult = (id, content, isError) => ({
  ...MAIN,
  type: "user",
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] },
});
const success = (text) => ({
  ...MAIN,
  type: "result",
  subtype: "success",
  is_error: false,
  result: text,
  ...(sessionModel === "haiku" ? {} : { modelUsage: { [sessionModel]: { contextWindow: 200000 } } }),
});

/** A streamed text reply: deltas, then the full message the SDK sends after them. */
function* say(...parts) {
  const id = `msg_${++seq}`;
  yield start(id);
  for (const part of parts) yield delta(part);
  yield assistant(id, [{ type: "text", text: parts.join("") }]);
}

/** A Bash `npm test` call, asked about through canUseTool as the SDK asks; its result is what the answer allowed. */
async function* bash(options, signal) {
  const id = `toolu_bash_${++seq}`;
  const input = { command: "npm test" };
  yield assistant(`msg_${++seq}`, [{ type: "tool_use", id, name: "Bash", input }]);
  const decision = await options.canUseTool("Bash", input, { signal, toolUseID: id, requestId: `request_${seq}` });
  const allowed = decision.behavior === "allow";
  yield toolResult(id, allowed ? "ok" : decision.message, !allowed);
}

async function* toolTurn(options, signal, twice) {
  yield* say("Let me look.");
  yield assistant(`msg_${++seq}`, [
    { type: "tool_use", id: `toolu_read_${++seq}`, name: "Read", input: { file_path: "README.md" } },
  ]);
  yield toolResult(`toolu_read_${seq}`, "# Demo project", false);
  yield* bash(options, signal);
  if (twice) yield* bash(options, signal);
  yield* say("Done.");
  yield success("Done.");
}

const nothing = () => {};

/** A user message's text, and how many images it holds: a string, or content blocks as a message with images is sent. */
function userContent(content) {
  if (!Array.isArray(content)) return { text: String(content), images: 0 };
  const text = content.filter((b) => b.type === "text").map((b) => b.text);
  return { text: text.join("\n"), images: content.filter((b) => b.type === "image").length };
}
const helpers = { MAIN, assistant, toolResult, say, success, next: () => ++seq, seq: () => seq };

export function query({ prompt, options }) {
  const log = process.env.FEATRA_E2E_AGENT_LOG;
  if (log) {
    const { cwd, model, effort, systemPrompt, pathToClaudeCodeExecutable, permissionMode, settingSources } = options;
    const seen = { cwd, model, effort, systemPrompt, pathToClaudeCodeExecutable, permissionMode, settingSources };
    // Logged only when set, so the journeys that never resume see the options they always did.
    if (options.resume) seen.resume = options.resume;
    appendFileSync(log, `${JSON.stringify(seen)}\n`);
  }
  let release = null;
  let releaseTask = nothing;
  const taskStopped = new Promise((resolve) => (releaseTask = resolve));
  const stopped = () => new Promise((resolve) => (release = resolve));
  // Aborted on interrupt(), as the SDK aborts a permission request when its turn is interrupted.
  let turn = new AbortController();

  const session = sessionLog(options);

  /** A reply that starts (with its thinking first, if any) and waits for interrupt(), then ends as stopped. */
  async function* slow(thoughts, reply) {
    const waiting = stopped();
    yield start(`msg_${++seq}`);
    for (const thought of thoughts) yield thinking(thought);
    yield delta(reply);
    await waiting;
    yield { ...MAIN, type: "result", subtype: "error_during_execution", is_error: true, errors: [] };
  }

  async function* run() {
    for await (const message of prompt) {
      const content = message.message.content;
      const { text, images } = userContent(content);
      const files = Array.isArray(content) ? listedFiles(text) : null;
      const given = files ? await readListed(content, files, options) : null;
      const prompts = process.env.FEATRA_E2E_PROMPT_LOG;
      if (prompts)
        appendFileSync(prompts, `${JSON.stringify(given ? { text, images, ...given } : { text, images })}\n`);
      turns += 1;
      sessionModel = String(options.model);
      yield { ...MAIN, type: "system", subtype: "init", session_id: session.id, model: options.model };
      turn = new AbortController();
      // A story session's first message is the card, which holds any word: only its marker routes it, never a keyword.
      const brief = text.startsWith("You are working on");
      // So does the app's notice to the Dev Lead, which quotes a story's words ("I get a drafted feature"): it is echoed.
      const notice = text.startsWith("[Featra notice");
      // And the Tester's first message (STORY-93), which quotes the feature's and stories' words.
      const tester = text.startsWith("Write the user acceptance test scenarios for");
      // And STORY-95's messages from a UAT run, which quote its scenarios and the user's notes.
      const failures = text.startsWith("UAT failures for");
      const feedback = text.startsWith("UAT feedback on");
      const followUp = text.startsWith("Mark the UAT scenarios affected by the fixes for");
      const said = brief || notice || tester || failures || feedback || followUp ? "" : text;
      if (given) {
        yield* filesTurn(helpers, given);
      } else if (images > 0) {
        yield* say(`Got ${images} images.`);
        yield success(`Got ${images} images.`);
      } else if (commentCount(text) > 0) {
        yield* say(`Got ${commentCount(text)} comments.`);
        yield success(`Got ${commentCount(text)} comments.`);
      } else if (tester) {
        yield* testerTurn(helpers, options, text);
      } else if (failures) {
        yield* routeFailuresTurn(helpers, options, text);
      } else if (feedback) {
        yield* routeFeedbackTurn(helpers, options, text);
      } else if (followUp) {
        yield* followUpTurn(helpers, options, text);
      } else if (brief && process.env.FEATRA_E2E_REPORT === "evidence") {
        yield* evidenceTurn(helpers, options, text);
      } else if (brief && process.env.FEATRA_E2E_REPORT === "proof") {
        yield* proofTurn(helpers, options, text);
      } else if (brief && process.env.FEATRA_E2E_REPORT?.startsWith("design")) {
        yield* designStoryTurn(helpers, options, text);
      } else if (brief && process.env.FEATRA_E2E_REPORT === "knowledge") {
        yield* knowledgeTurn(helpers, options);
      } else if (brief && process.env.FEATRA_E2E_REPORT) {
        yield* reportTurn(helpers, options, text);
      } else if (brief && process.env.FEATRA_E2E_STORY_TURN === "slow") {
        yield* slow(["The worktree is clean."], "Starting the story.");
      } else if (said.startsWith("plain words")) {
        yield* plainTurn(helpers);
      } else if (notice && process.env.FEATRA_E2E_LEAD_ORDERS) {
        yield* orderTurn(helpers, options, text, turn.signal);
      } else if (writeFileAsked(text)) {
        yield* writeFileTurn(helpers, options, writeFileAsked(text));
      } else if (said.startsWith("drive_browser")) {
        yield* browserTurn(helpers, options, said, turn.signal);
      } else if (said.includes("design findings") || said.includes("design clear")) {
        yield* designLeadTurn(helpers, options, said);
      } else if (said.includes("request_action")) {
        yield* requestActionTurn(helpers, options);
      } else if (said.includes("mark_changes_handled")) {
        yield* markChangesHandledTurn(helpers, options);
      } else if (said.includes("write_summary")) {
        yield* writeSummaryTurn(helpers, options);
      } else if (said.includes("report_bug")) {
        yield* reportBugTurn(helpers, options);
      } else if (said.includes("subagent")) {
        yield* subagentTurn(helpers, options, turn.signal, taskStopped);
      } else if (said.includes("decide")) {
        yield* decideTurn(helpers, options);
      } else if (said.includes("draft")) {
        yield* draftTurn(helpers, options, said.includes("again"));
      } else if (said.includes("tool")) {
        yield* toolTurn(options, turn.signal, said.includes("twice"));
      } else if (said.includes("question")) {
        yield* questionTurn(helpers, options, turn.signal, said.includes("one question"));
      } else if (said.includes("slow")) {
        yield* slow([], "Thinking it over");
      } else {
        const kept = session.earlier.length > 0 ? `, after: ${session.earlier.join(", ")}` : "";
        // Written before the reply shows, as Claude does, so a restart right after it finds the turn.
        session.write(text, `You said: ${text}${kept}`);
        session.earlier.push(text);
        yield* say("You said: ", text, ...(kept ? [kept] : []));
        yield success(`You said: ${text}${kept}`);
      }
    }
  }

  return Object.assign(run(), {
    interrupt: async () => {
      turn.abort();
      release?.();
    },
    // Ends the subagent's task, as the SDK's Query.stopTask does; the subagent turn then reports it stopped.
    stopTask: async () => releaseTask(),
    // Ends the agent, as the SDK's Query.close does.
    close: () => turn.abort(),
  });
}
