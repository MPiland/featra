/**
 * What a Claude agent may do in the attachments folder (STORY-84, ADR 0058): read the files a message names there,
 * without asking and in every mode, and never change them. The folder is not one of the session's working folders, as
 * `additionalDirectories` would let an edit mode change the files other chats sent. A PreToolUse hook, which Claude
 * runs before its permission modes, allows Read, Glob and Grep inside it and refuses every tool that edits a file
 * there. Anything else the agent does there is outside the project, so it asks as it would anywhere else.
 */
import { isAbsolute, relative, resolve } from "node:path";
import type { HookCallback, HookJSONOutput, Options } from "@anthropic-ai/claude-agent-sdk";
import { isRecord } from "@featra/work-format/guards";

/** Each tool that only reads, by the input naming where. */
const READS: Readonly<Record<string, string>> = { Read: "file_path", Glob: "path", Grep: "path" };
/** Each tool that changes a file, by the input naming it. */
const EDITS: Readonly<Record<string, string>> = {
  Write: "file_path",
  Edit: "file_path",
  MultiEdit: "file_path",
  NotebookEdit: "notebook_path",
};

export const ATTACHMENTS_READ_ONLY = "Attached files are read-only. Copy one into the project to change it.";

const within = (folder: string, path: string) => {
  const rel = relative(folder, resolve(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Whether a tool call, as Claude names it, is let through in `folders` (allow), refused (deny), or left to ask (null). */
export function attachmentsDecision(tool: string, input: unknown, folders: readonly string[]): "allow" | "deny" | null {
  const key = READS[tool] ?? EDITS[tool];
  const path = key && isRecord(input) ? input[key] : undefined;
  if (typeof path !== "string" || !path || !folders.some((f) => within(f, path))) return null;
  return tool in READS ? "allow" : "deny";
}

const decided = (decision: "allow" | "deny"): HookJSONOutput => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: decision,
    ...(decision === "deny" ? { permissionDecisionReason: ATTACHMENTS_READ_ONLY } : {}),
  },
});

/** The hooks that keep `folders` read-only for the agent; none without folders. */
export function attachmentsHooks(folders: readonly string[]): Pick<Options, "hooks"> {
  if (!folders.length) return {};
  const hook: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const decision = attachmentsDecision(input.tool_name, input.tool_input, folders);
    return decision ? decided(decision) : {};
  };
  return { hooks: { PreToolUse: [{ hooks: [hook] }] } };
}
