/**
 * The scripted turns of fake-agent-sdk.mjs that need more than a reply: a background subagent (STORY-55), an
 * AskUserQuestion, a report_bug (STORY-13), a request_action (STORY-68), a write_summary (STORY-69), the Tester's
 * save_scenarios (STORY-93) and STORY-95's route_failure, route_feedback and mark_affected. Each takes the SDK fake's message builders as `h`, so the numbering and
 * token use stay in one place.
 */
import { callMcpTool } from "./fake-mcp-client.mjs";

const SUB_CALL = "toolu_agent_1";
const SUB_TASK = "task_sub_1";
/** A message of the subagent's own conversation, tagged with the call that started it and its task. */
const inSub = (message) => ({ ...message, parent_tool_use_id: SUB_CALL, agent_id: SUB_TASK });

/** The agent spawns a background subagent; its Bash needs approval (as itself), and it runs until stopTask ends it. */
export async function* subagentTurn(h, options, signal, waitForStop) {
  const { MAIN, assistant, toolResult, say, success, next, seq } = h;
  yield assistant(`msg_${next()}`, [
    { type: "tool_use", id: SUB_CALL, name: "Agent", input: { description: "Review the diff" } },
  ]);
  yield {
    ...MAIN,
    type: "system",
    subtype: "task_started",
    task_id: SUB_TASK,
    tool_use_id: SUB_CALL,
    description: "Review the diff",
    subagent_type: "reviewer",
    task_type: "local_agent",
    is_backgrounded: true,
    prompt: "Review the diff.",
  };
  yield inSub(assistant(`msg_${next()}`, [{ type: "text", text: "Reading the diff." }]));
  const id = `toolu_sub_bash_${next()}`;
  const input = { command: "npm test" };
  yield inSub(assistant(`msg_${next()}`, [{ type: "tool_use", id, name: "Bash", input }]));
  const decision = await options.canUseTool("Bash", input, {
    signal,
    toolUseID: id,
    requestId: `request_${seq()}`,
    agentID: SUB_TASK,
  });
  const allowed = decision.behavior === "allow";
  yield inSub(toolResult(id, allowed ? "ok" : decision.message, !allowed));
  yield inSub(assistant(`msg_${next()}`, [{ type: "text", text: "Tests ran, still reviewing." }]));
  await waitForStop;
  yield { ...MAIN, type: "system", subtype: "task_notification", task_id: SUB_TASK, status: "stopped", summary: "" };
  yield* say("Subagent stopped.");
  yield success("Done.");
}

const QUESTIONS = [
  {
    question: "Which colour do you prefer?",
    header: "Colour",
    options: [
      { label: "Blue", description: "Calm" },
      { label: "Red", description: "Loud" },
    ],
    multiSelect: false,
  },
  {
    question: "Which features?",
    header: "Features",
    options: [
      { label: "Search", description: "Find things" },
      { label: "Export", description: "Get data out" },
    ],
    multiSelect: true,
  },
];

/**
 * An AskUserQuestion call, asked through canUseTool as the SDK asks; the tool's result says what the user chose. `one`
 * asks the choice of one alone (STORY-86: a question the chat list answers in one step).
 */
export async function* questionTurn(h, options, signal, one = false) {
  const { assistant, toolResult, say, success, next, seq } = h;
  const id = `toolu_ask_${next()}`;
  const input = { questions: one ? QUESTIONS.slice(0, 1) : QUESTIONS };
  yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: "AskUserQuestion", input }]);
  const decision = await options.canUseTool("AskUserQuestion", input, {
    signal,
    toolUseID: id,
    requestId: `request_${seq()}`,
  });
  const allowed = decision.behavior === "allow";
  const given = allowed
    ? Object.entries(decision.updatedInput.answers)
        .map(([q, a]) => `"${q}"="${a}"`)
        .join(", ")
    : "";
  yield toolResult(id, allowed ? given : decision.message, !allowed);
  yield* say(allowed ? `Got: ${given}` : "No answer.");
  yield success("Done.");
}

/** The bug the fake Dev Lead reports: blamed on FEAT-2, so Featra proposes it under that feature while it is started. */
export const REPORTED_BUG = {
  title: "Flaky save",
  description: "Save sometimes shows an error, then works.",
  cause: "FEAT-2",
};

/** Reports a bug through the Featra MCP's report_bug, as the Dev Lead would; the call answers once the user is asked. */
export async function* reportBugTurn(h, options) {
  const { assistant, toolResult, say, success, next } = h;
  const spec = options.mcpServers?.featra;
  if (!spec) {
    yield* say("No Featra MCP.");
    yield success("No Featra MCP.");
    return;
  }
  const id = `toolu_mcp_${next()}`;
  yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: "mcp__featra__report_bug", input: REPORTED_BUG }]);
  const result = await callMcpTool(spec, "report_bug", REPORTED_BUG);
  yield toolResult(id, result.text, result.isError);
  yield* say(`Tool said: ${result.text}`);
  yield success("Done.");
}

/** The request the fake agent makes: its last command would leave a file at FEATRA_E2E_ACTION_MARKER if it ever ran. */
export function requestedAction() {
  const marker = process.env.FEATRA_E2E_ACTION_MARKER ?? "featra-action-ran.txt";
  return {
    title: "Sign in to the CLI",
    why: "The release needs your account.",
    steps: [
      { text: "Run this in a terminal.", command: "gh auth login" },
      { text: "Pick your account in the browser." },
      { text: "Check it worked.", command: `node -e "require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')"` },
    ],
  };
}

/** Asks the user to do something through the Featra MCP's request_action, and says back the call's result. */
export async function* requestActionTurn(h, options) {
  const { assistant, toolResult, say, success, next } = h;
  const spec = options.mcpServers?.featra;
  if (!spec) {
    yield* say("No Featra MCP.");
    yield success("No Featra MCP.");
    return;
  }
  const id = `toolu_mcp_${next()}`;
  const input = requestedAction();
  yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: "mcp__featra__request_action", input }]);
  const result = await callMcpTool(spec, "request_action", input);
  yield toolResult(id, result.text, result.isError);
  yield* say(`Tool said: ${result.text}`);
  yield success("Done.");
}

/** The summary the fake Dev Lead writes of FEAT-2 for its review screen (STORY-69). */
export const WRITTEN_SUMMARY = {
  feature: "FEAT-2",
  summary: "Both stories are built. The summary is merged; the proof view is still in progress.",
};

/**
 * Calls Featra MCP tools one after another as an agent would, each `[tool, input]`, and says what each answered; says so
 * when Featra gave it no MCP.
 */
async function* toolCallsTurn(h, options, calls) {
  const { assistant, toolResult, say, success, next } = h;
  const spec = options.mcpServers?.featra;
  if (!spec) {
    yield* say("No Featra MCP.");
    yield success("No Featra MCP.");
    return;
  }
  for (const [tool, input] of calls) {
    const id = `toolu_mcp_${next()}`;
    yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name: `mcp__featra__${tool}`, input }]);
    const result = await callMcpTool(spec, tool, input);
    yield toolResult(id, result.text, result.isError);
    yield* say(`Tool said: ${result.text}`);
  }
  yield success("Done.");
}

/** Calls one Featra MCP tool as the Dev Lead would, and says what it answered. */
const leadToolTurn = (h, options, tool, input) => toolCallsTurn(h, options, [[tool, input]]);

/** Writes the feature's summary through the Featra MCP's write_summary, as the Dev Lead would (STORY-69). */
export const writeSummaryTurn = (h, options) => leadToolTurn(h, options, "write_summary", WRITTEN_SUMMARY);

/** What the fake Dev Lead says it changed on FEAT-2 when it marks the changes asked handled (STORY-71). */
export const CHANGES_HANDLED = {
  feature: "FEAT-2",
  reply: "Renamed the Save button to Keep.",
};

/** Marks the changes asked on FEAT-2 handled through the Featra MCP's mark_changes_handled (STORY-71). */
export const markChangesHandledTurn = (h, options) => leadToolTurn(h, options, "mark_changes_handled", CHANGES_HANDLED);

/** What the fake Tester writes from its prompt: one scenario for each story the prompt gives, from that story (STORY-93). */
export function testerScenarios(prompt) {
  const feature = /scenarios for (FEAT-\d+)/.exec(prompt)?.[1] ?? "";
  const scenarios = [...prompt.matchAll(/^## (STORY-\d+): (.+)$/gm)].map(([, story, title]) => ({
    title: `Check ${title}`,
    steps: ["Open Featra", `Try ${title}`],
    expected: "It works as the story promised.",
    story,
  }));
  return { feature, scenarios };
}

/** Saves the feature's scenarios through the Featra MCP's save_scenarios, as the Tester would (STORY-93). */
export const testerTurn = (h, options, prompt) => leadToolTurn(h, options, "save_scenarios", testerScenarios(prompt));

/** The scenarios a UAT message quotes, `- "title" (from STORY-n)`, in its text after `from` (STORY-95). */
const quoted = (text) =>
  [...text.matchAll(/^- "(.+)" \(from (STORY-\d+)\)/gm)].map(([, title, story]) => ({ title, story }));

/** The Dev Lead puts each failure the user sent back on the story it came from, through route_failure (STORY-95). */
export function routeFailuresTurn(h, options, prompt) {
  const feature = /^UAT failures for (FEAT-\d+)/.exec(prompt)?.[1] ?? "";
  const calls = quoted(prompt).map(({ title, story }) => ["route_failure", { feature, scenario: title, to: story }]);
  return toolCallsTurn(h, options, calls);
}

/** The Dev Lead adds the user's feedback to the roadmap, through route_feedback (STORY-95). */
export function routeFeedbackTurn(h, options, prompt) {
  const [, feature = "", n = "0"] = /^UAT feedback on (FEAT-\d+) \(#(\d+)\)/.exec(prompt) ?? [];
  return leadToolTurn(h, options, "route_feedback", { feature, feedback: Number(n), to: "roadmap" });
}

/** The follow-up Tester marks the first passed scenario affected by the fixes, through mark_affected (STORY-95). */
export function followUpTurn(h, options, prompt) {
  const feature = /^Mark the UAT scenarios affected by the fixes for (FEAT-\d+)/.exec(prompt)?.[1] ?? "";
  const passed = quoted(prompt.slice(prompt.indexOf("Passed:")));
  return leadToolTurn(h, options, "mark_affected", { feature, scenarios: passed.slice(0, 1).map((s) => s.title) });
}
