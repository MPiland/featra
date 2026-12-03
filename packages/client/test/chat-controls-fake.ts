/** A chat's controls and settings on the fake chat server (STORY-22): its role's, then what `chat.configure` changed. */
import type { AttachmentRules } from "@featra/work-format/attachment-files";
import type { ChatControls, ChatSettings } from "@featra/work-format/chat-controls";
import type { ChatBridge } from "../src/chats.ts";

/**
 * What the fake server's agent offers, as Claude's adapter lists it: each choice's value is Claude's own name, sent back
 * on a change, and its label is what the composer shows (STORY-82).
 */
export const CLAUDE_CONTROLS: ChatControls = {
  models: [
    { value: "sonnet", label: "Sonnet" },
    { value: "opus", label: "Opus" },
    { value: "haiku", label: "Haiku" },
  ],
  efforts: [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
  ],
  modes: [
    { value: "default", label: "Ask" },
    { value: "plan", label: "Plan" },
    { value: "bypassPermissions", label: "Bypass permissions", fullAccess: true },
  ],
};

export function fakeChatControls(
  calls: string[],
  host: { configureError?: string; attach?: { rules: AttachmentRules } },
  roleOf: (id: string) => { id: string; model: string; effort: string } | undefined,
): Pick<ChatBridge, "controls" | "configure"> {
  const settings = new Map<string, ChatSettings>();
  // What the agent takes as attachments (STORY-84), when the test gave its provider rules.
  const attachments = host.attach ? { attachments: host.attach.rules } : {};
  const settingsOf = (id: string): ChatSettings | null => {
    const kept = settings.get(id);
    if (kept) return kept;
    const role = roleOf(id);
    if (!role) return null;
    const fresh = { role: role.id, model: role.model, effort: role.effort, mode: "default" };
    settings.set(id, fresh);
    return fresh;
  };
  return {
    controls: async (id) => {
      calls.push(`chat.controls:${id}`);
      const kept = settingsOf(id);
      return kept
        ? { ok: true, state: { controls: CLAUDE_CONTROLS, settings: kept, ...attachments } }
        : { ok: false, error: "No chat." };
    },
    configure: async (id, change) => {
      calls.push(`chat.configure:${id}:${JSON.stringify(change)}`);
      if (host.configureError) return { ok: false, error: host.configureError };
      const was = settingsOf(id);
      if (!was) return { ok: false, error: "No chat." };
      const next = { ...was, ...change };
      settings.set(id, next);
      return { ok: true, state: { controls: CLAUDE_CONTROLS, settings: next, ...attachments } };
    },
  };
}
