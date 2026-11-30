/** A chat's browser tools on the fake chat server (STORY-40): the project's setting until the chat switches them. */
import type { ChatBridge } from "../src/chats.ts";

export interface BrowserToolsHost {
  /** Whether a chat starts with its agent's browser tools: the project's setting. Default: off. */
  browserTools?: boolean;
  /** What `chat.browserTools` refuses a switch with, if anything. */
  browserToolsError?: string;
}

export function fakeBrowserTools(calls: string[], host: BrowserToolsHost): NonNullable<ChatBridge["browserTools"]> {
  const tools = new Map<string, boolean>();
  return async (id, on) => {
    calls.push(`chat.browserTools:${id}${on === undefined ? "" : `:${on}`}`);
    if (on === undefined) return { ok: true, on: tools.get(id) ?? host.browserTools ?? false };
    if (host.browserToolsError) return { ok: false, error: host.browserToolsError };
    tools.set(id, on);
    return { ok: true, on };
  };
}
