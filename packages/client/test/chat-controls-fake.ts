/** A chat's controls and settings on the fake chat server (STORY-22): its role's, then what `chat.configure` changed. */
import type { ChatControls, ChatSettings } from "@featra/work-format/chat-controls";
import type { ChatBridge } from "../src/chats.ts";

/** What the fake server's agent offers: Claude's own names, as its adapter lists them. */
export const CLAUDE_CONTROLS: ChatControls = {
  models: ["sonnet", "opus", "haiku"].map((value) => ({ value, label: value })),
  efforts: ["low", "medium", "high"].map((value) => ({ value, label: value })),
  modes: [
    { value: "default", label: "default (Ask)" },
    { value: "plan", label: "plan" },
    { value: "bypassPermissions", label: "bypassPermissions", fullAccess: true },
  ],
};

export function fakeChatControls(
  calls: string[],
  host: { configureError?: string },
  roleOf: (id: string) => { id: string; model: string; effort: string } | undefined,
): Pick<ChatBridge, "controls" | "configure"> {
  const settings = new Map<string, ChatSettings>();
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
        ? { ok: true, state: { controls: CLAUDE_CONTROLS, settings: kept } }
        : { ok: false, error: "No chat." };
    },
    configure: async (id, change) => {
      calls.push(`chat.configure:${id}:${JSON.stringify(change)}`);
      if (host.configureError) return { ok: false, error: host.configureError };
      const was = settingsOf(id);
      if (!was) return { ok: false, error: "No chat." };
      const next = { ...was, ...change };
      settings.set(id, next);
      return { ok: true, state: { controls: CLAUDE_CONTROLS, settings: next } };
    },
  };
}
