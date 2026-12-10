/**
 * The words a tool call shows the user (STORY-81, ADR 0056): a short past-tense label for its row ("Updated STORY-12",
 * "Ran tests") and the same thing as a request for its approval ("Run tests"). Pure and provider-neutral: a provider
 * prefixes MCP tools with its server's name (`mcp__featra__update_card` on Claude), and the label never shows that
 * name. An unknown tool reads as words made from its name. The raw name and input stay in the row's details.
 */
import { commandKind, type CommandKind } from "./command-kind.ts";
import { isRecord } from "./utils/guards.ts";

export interface ToolLabel {
  /** What the call did, for its row: "Ran tests". */
  done: string;
  /** What the call asks to do, for its approval: "Run tests". */
  ask: string;
  /** Calls with the same group in a row fold into one line, which says how many: "Read 3 files". */
  group?: string;
  /** The call's summary is words for the user (a question's text), shown beside the label. */
  quotes?: true;
}

/** The plural line for a run of calls of one group. */
const GROUPS: Readonly<Record<string, (n: number) => string>> = {
  read: (n) => `Read ${n} files`,
  edit: (n) => `Edited ${n} files`,
  write: (n) => `Wrote ${n} files`,
  search: (n) => `Ran ${n} searches`,
  web: (n) => `Opened ${n} pages`,
};

/** The line for `count` calls of `group` in a row. */
export function groupLabel(group: string, count: number): string {
  return GROUPS[group]?.(count) ?? `Used ${count} tools`;
}

/**
 * The tool's own name, without the provider's server prefix: `mcp__featra__update_card`, `featra.update_card` and
 * `featra/update_card` are all `update_card`.
 */
export function baseToolName(name: string): string {
  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  if (mcp?.[1]) return mcp[1];
  const cut = Math.max(name.lastIndexOf("."), name.lastIndexOf("/"));
  return cut >= 0 && cut < name.length - 1 ? name.slice(cut + 1) : name;
}

const text = (input: unknown, key: string): string | undefined => {
  if (!isRecord(input)) return undefined;
  const value = input[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};

/** The file's name, without its folders. */
export const fileName = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() ?? path;

function host(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

const label = (done: string, ask: string, group?: string): ToolLabel => (group ? { done, ask, group } : { done, ask });

/** A file tool: "Read README.md", or "Read a file" when the input names none. */
function fileTool(done: string, ask: string, group: string, input: unknown, key = "file_path"): ToolLabel {
  const path = text(input, key);
  const what = path ? fileName(path) : "a file";
  return label(`${done} ${what}`, `${ask} ${what}`, group);
}

/** A shell command reads by what its program is for (command-kind.ts), never the command line. */
const COMMANDS: Readonly<Record<CommandKind, readonly [string, string]>> = {
  tests: ["Ran tests", "Run tests"],
  install: ["Installed dependencies", "Install dependencies"],
  checks: ["Ran checks", "Run checks"],
  build: ["Built the project", "Build the project"],
  command: ["Ran a command", "Run a command"],
};

function commandLabel(input: unknown): ToolLabel {
  const [done, ask] = COMMANDS[commandKind(text(input, "command") ?? "")];
  return label(done, ask);
}

/** "Updated STORY-12", or `fallback` when the input names no card. */
function cardLabel(done: string, ask: string, input: unknown, key: string, fallback: string): ToolLabel {
  const id = text(input, key);
  return id ? label(`${done} ${id}`, `${ask} ${id}`) : label(`${done} ${fallback}`, `${ask} ${fallback}`);
}

function draftLabel(input: unknown): ToolLabel {
  const feature: unknown = isRecord(input) ? input.feature : undefined;
  const title = text(feature, "title");
  return title ? label(`Drafted ${title}`, `Draft ${title}`) : label("Drafted cards", "Draft cards");
}

function skillLabel(input: unknown): ToolLabel {
  const skill = text(input, "skill");
  return skill ? label(`Used the ${skill} skill`, `Use the ${skill} skill`) : label("Used a skill", "Use a skill");
}

function pageLabel(input: unknown): ToolLabel {
  const where = host(text(input, "url")) ?? "a page";
  return label(`Opened ${where}`, `Open ${where}`, "web");
}

/** The labels of the tools Featra knows: the agents' built-in tools and Featra's own MCP tools. */
const KNOWN: Readonly<Record<string, (input: unknown) => ToolLabel>> = {
  Read: (i) => fileTool("Read", "Read", "read", i),
  Write: (i) => fileTool("Wrote", "Write", "write", i),
  Edit: (i) => fileTool("Edited", "Edit", "edit", i),
  MultiEdit: (i) => fileTool("Edited", "Edit", "edit", i),
  NotebookEdit: (i) => fileTool("Edited", "Edit", "edit", i, "notebook_path"),
  Bash: commandLabel,
  BashOutput: () => label("Checked a command", "Check a command"),
  KillShell: () => label("Stopped a command", "Stop a command"),
  KillBash: () => label("Stopped a command", "Stop a command"),
  TaskOutput: () => label("Checked a subagent", "Check a subagent"),
  ListMcpResourcesTool: () => label("Listed connected resources", "List connected resources"),
  ReadMcpResourceTool: () => label("Read a connected resource", "Read a connected resource"),
  SlashCommand: () => label("Ran a saved command", "Run a saved command"),
  Glob: () => label("Searched for files", "Search for files", "search"),
  Grep: () => label("Searched the code", "Search the code", "search"),
  WebFetch: pageLabel,
  WebSearch: () => label("Searched the web", "Search the web", "search"),
  Task: () => label("Started a subagent", "Start a subagent"),
  Agent: () => label("Started a subagent", "Start a subagent"),
  TodoWrite: () => label("Updated the plan", "Update the plan"),
  ExitPlanMode: () => label("Shared a plan", "Share a plan"),
  AskUserQuestion: () => ({ ...label("Asked a question", "Ask a question"), quotes: true }),
  Skill: skillLabel,
  update_card: (i) => cardLabel("Updated", "Update", i, "card", "the card"),
  draft_cards: draftLabel,
  start_feature: (i) => cardLabel("Started", "Start", i, "feature", "the feature"),
  spawn_session: (i) => {
    const story = text(i, "story");
    return story
      ? label(`Started an agent on ${story}`, `Start an agent on ${story}`)
      : label("Started an agent", "Start an agent");
  },
  message_session: (i) => cardLabel("Messaged", "Message", i, "story", "an agent"),
  log_decision: () => label("Logged a decision", "Log a decision"),
  defer_question: () => label("Parked a question", "Park a question"),
  propose_check_command: () => label("Suggested a check", "Suggest a check"),
  mark_changes_handled: () => label("Handled the requested changes", "Mark the changes handled"),
  write_summary: (i) => cardLabel("Wrote the summary for", "Write the summary for", i, "feature", "the feature"),
  save_scenarios: (i) => cardLabel("Saved the scenarios for", "Save the scenarios for", i, "feature", "the feature"),
  report_bug: () => label("Reported a bug", "Report a bug"),
  request_merge: (i) => cardLabel("Asked to merge", "Merge", i, "story", "the story"),
  request_action: () => label("Asked you to do something", "Ask you to do something"),
  browser_open: pageLabel,
  browser_read: () => label("Read the page", "Read the page"),
  browser_click: () => label("Clicked on the page", "Click on the page"),
  browser_type: () => label("Typed on the page", "Type on the page"),
  browser_screenshot: () => label("Took a screenshot", "Take a screenshot"),
  browser_console: () => label("Read the page's console", "Read the page's console"),
};

/** Verbs an unknown tool's name may start with, and their past tense. */
const PAST: Readonly<Record<string, string>> = {
  add: "Added",
  check: "Checked",
  close: "Closed",
  create: "Created",
  delete: "Deleted",
  edit: "Edited",
  fetch: "Fetched",
  find: "Found",
  get: "Got",
  list: "Listed",
  move: "Moved",
  open: "Opened",
  post: "Posted",
  query: "Queried",
  read: "Read",
  remove: "Removed",
  run: "Ran",
  search: "Searched",
  send: "Sent",
  set: "Set",
  start: "Started",
  stop: "Stopped",
  update: "Updated",
  upload: "Uploaded",
  write: "Wrote",
};

/** "createIssue", "create-issue" and "create_issue" all read "create issue". */
const words = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.\s]+/g, " ")
    .trim()
    .toLowerCase();

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** An unknown tool's label, made from its name: "Created issue", or "Used weather" when it starts with no known verb. */
function unknownLabel(base: string): ToolLabel {
  const all = words(base);
  if (!all) return label("Used a tool", "Use a tool");
  const [verb = "", ...rest] = all.split(" ");
  const past = Object.hasOwn(PAST, verb) ? PAST[verb] : undefined;
  const object = rest.join(" ");
  if (past) return label(object ? `${past} ${object}` : past, capital(all));
  return label(`Used ${all}`, `Use ${all}`);
}

/** The label of a call to `name` with `input`. */
export function toolLabel(name: string, input: unknown): ToolLabel {
  const base = baseToolName(name);
  const known = Object.hasOwn(KNOWN, base) ? KNOWN[base] : undefined;
  return known ? known(input) : unknownLabel(base);
}

/** A tool as a rule for Allow for this chat names it: its own name when it has no prefix, else its words. */
export const ruleToolName = (name: string) => (baseToolName(name) === name ? name : `"${toolLabel(name, {}).ask}"`);

/** A rule that allows every call to a tool: `Every "Create issue" call`, never its prefixed name. */
export const everyCall = (name: string) => `Every "${toolLabel(name, {}).ask}" call`;
