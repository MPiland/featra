/** STORY-81: every tool call reads as a short human label, never the provider's raw tool name. */
import { describe, expect, it } from "vitest";
import { baseToolName, groupLabel, toolLabel } from "../src/tool-label.ts";

describe("baseToolName", () => {
  it.each([
    ["mcp__featra__update_card", "update_card"],
    ["mcp__claude_ai_Slack__send_message", "send_message"],
    ["featra.update_card", "update_card"],
    ["featra/update_card", "update_card"],
    ["Bash", "Bash"],
    ["request_action", "request_action"],
  ])("reads %s as %s", (name, base) => {
    expect(baseToolName(name)).toBe(base);
  });
});

describe("toolLabel: built-in tools", () => {
  it.each([
    ["Read", { file_path: "D:/dev/app/README.md" }, "Read README.md", "Read README.md"],
    ["Read", {}, "Read a file", "Read a file"],
    ["Write", { file_path: "/home/me/app/src/a.ts" }, "Wrote a.ts", "Write a.ts"],
    ["Edit", { file_path: "C:\\app\\src\\b.tsx" }, "Edited b.tsx", "Edit b.tsx"],
    ["MultiEdit", { file_path: "src/c.css" }, "Edited c.css", "Edit c.css"],
    ["NotebookEdit", { notebook_path: "n/plot.ipynb" }, "Edited plot.ipynb", "Edit plot.ipynb"],
    ["Bash", { command: "npm test" }, "Ran tests", "Run tests"],
    ["Bash", { command: "pnpm exec vitest run src" }, "Ran tests", "Run tests"],
    ["Bash", { command: "pnpm install --frozen-lockfile" }, "Installed dependencies", "Install dependencies"],
    ["Bash", { command: "pnpm lint && pnpm typecheck" }, "Ran checks", "Run checks"],
    ["Bash", { command: "npm run build" }, "Built the project", "Build the project"],
    ["Bash", { command: "git add -A" }, "Ran a command", "Run a command"],
    ["Bash", { command: "ls -la" }, "Ran a command", "Run a command"],
    ["BashOutput", {}, "Checked a command", "Check a command"],
    ["KillBash", {}, "Stopped a command", "Stop a command"],
    ["KillShell", {}, "Stopped a command", "Stop a command"],
    ["TaskOutput", {}, "Checked a subagent", "Check a subagent"],
    ["ListMcpResourcesTool", {}, "Listed connected resources", "List connected resources"],
    ["ReadMcpResourceTool", {}, "Read a connected resource", "Read a connected resource"],
    ["SlashCommand", { command: "/review" }, "Ran a saved command", "Run a saved command"],
    ["Glob", { pattern: "**/*.ts" }, "Searched for files", "Search for files"],
    ["Grep", { pattern: "TODO" }, "Searched the code", "Search the code"],
    ["WebFetch", { url: "https://example.com/docs" }, "Opened example.com", "Open example.com"],
    ["WebFetch", { url: "not a url" }, "Opened a page", "Open a page"],
    ["WebSearch", { query: "vitest" }, "Searched the web", "Search the web"],
    ["Task", { description: "Look around" }, "Started a subagent", "Start a subagent"],
    ["Agent", {}, "Started a subagent", "Start a subagent"],
    ["TodoWrite", {}, "Updated the plan", "Update the plan"],
    ["Skill", { skill: "tdd" }, "Used the tdd skill", "Use the tdd skill"],
    ["AskUserQuestion", {}, "Asked a question", "Ask a question"],
  ])("%s %j reads %s", (name, input, done, ask) => {
    expect(toolLabel(name, input)).toMatchObject({ done, ask });
  });
});

describe("toolLabel: a command reads by the program that runs, not a word anywhere in it (review M2)", () => {
  it.each([
    ["rm -rf test-results", "Ran a command", "Run a command"],
    ["rm -rf dist build", "Ran a command", "Run a command"],
    ["ls tests", "Ran a command", "Run a command"],
    ["grep -r test src", "Ran a command", "Run a command"],
    ["echo lint && git status", "Ran a command", "Run a command"],
    ["cd apps/desktop && pnpm test", "Ran tests", "Run tests"],
    ["CI=1 npx playwright test e2e/a.spec.ts", "Ran tests", "Run tests"],
    ["env NODE_ENV=test pnpm run test:unit", "Ran tests", "Run tests"],
    ["cargo test --all", "Ran tests", "Run tests"],
    ["python -m pytest -q", "Ran tests", "Run tests"],
    ["uv run pytest", "Ran tests", "Run tests"],
    ["pip install -r requirements.txt", "Installed dependencies", "Install dependencies"],
    ["yarn add react", "Installed dependencies", "Install dependencies"],
    ["pnpm exec tsc -p . --noEmit", "Ran checks", "Run checks"],
    ["npm run typecheck", "Ran checks", "Run checks"],
    ["pnpm build:app", "Built the project", "Build the project"],
    ["go build ./...", "Built the project", "Build the project"],
    ["pnpm dev", "Ran a command", "Run a command"],
    ["", "Ran a command", "Run a command"],
  ])("%j reads %s", (command, done, ask) => {
    expect(toolLabel("Bash", { command })).toMatchObject({ done, ask });
  });
});

describe("toolLabel: Featra's tools, under any provider prefix", () => {
  it.each([
    ["update_card", { card: "STORY-12" }, "Updated STORY-12"],
    ["update_card", { status: "Done" }, "Updated the card"],
    ["draft_cards", { feature: { title: "Search" } }, "Drafted Search"],
    ["draft_cards", {}, "Drafted cards"],
    ["start_feature", { feature: "FEAT-5" }, "Started FEAT-5"],
    ["spawn_session", { story: "STORY-9" }, "Started an agent on STORY-9"],
    ["message_session", { story: "STORY-9", text: "hi" }, "Messaged STORY-9"],
    ["log_decision", {}, "Logged a decision"],
    ["defer_question", {}, "Parked a question"],
    ["propose_check_command", { command: "pnpm test" }, "Suggested a check"],
    ["mark_changes_handled", {}, "Handled the requested changes"],
    ["write_summary", { feature: "FEAT-2" }, "Wrote the summary for FEAT-2"],
    ["report_bug", { title: "x" }, "Reported a bug"],
    ["request_merge", { story: "STORY-3" }, "Asked to merge STORY-3"],
    ["request_action", { title: "Sign in" }, "Asked you to do something"],
    ["browser_open", { url: "http://localhost:5173/" }, "Opened localhost:5173"],
    ["browser_read", {}, "Read the page"],
    ["browser_click", {}, "Clicked on the page"],
    ["browser_type", {}, "Typed on the page"],
    ["browser_screenshot", {}, "Took a screenshot"],
    ["browser_console", {}, "Read the page's console"],
  ])("%s %j reads %s", (tool, input, done) => {
    for (const name of [tool, `mcp__featra__${tool}`, `featra.${tool}`]) {
      const label = toolLabel(name, input);
      expect(label.done).toBe(done);
      expect(label.done).not.toMatch(/mcp__|__|_/);
    }
  });
});

describe("toolLabel: unknown tools", () => {
  it.each([
    ["mcp__github__create_issue", "Created issue", "Create issue"],
    ["mcp__linear__listProjects", "Listed projects", "List projects"],
    ["mcp__weather__forecast", "Used forecast", "Use forecast"],
    ["some-server/get-weather-report", "Got weather report", "Get weather report"],
    ["mcp__x__run", "Ran", "Run"],
    ["mcp__x__constructor", "Used constructor", "Use constructor"],
  ])("%s reads %s", (name, done, ask) => {
    expect(toolLabel(name, {})).toMatchObject({ done, ask });
    expect(toolLabel(name, {}).done).not.toContain("mcp__");
  });
});

describe("groupLabel", () => {
  it("counts a run of calls of one kind", () => {
    expect(toolLabel("Read", {}).group).toBe("read");
    expect(groupLabel("read", 3)).toBe("Read 3 files");
    expect(groupLabel("edit", 2)).toBe("Edited 2 files");
    expect(groupLabel("search", 4)).toBe("Ran 4 searches");
    expect(groupLabel("other", 2)).toBe("Used 2 tools");
  });

  it("leaves calls that need their own line ungrouped", () => {
    expect(toolLabel("Bash", { command: "npm test" }).group).toBeUndefined();
    expect(toolLabel("update_card", { card: "STORY-1" }).group).toBeUndefined();
  });
});
