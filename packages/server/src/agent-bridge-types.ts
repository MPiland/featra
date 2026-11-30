/** What the Featra MCP's way into the server offers (agent-bridge.ts, STORY-47, ADR 0019). */
import type { AgentMethod, AgentMethods, AgentPush } from "@featra/work-format";
import type { McpAttach } from "./chat-manager-types.ts";
export interface AgentBridge extends McpAttach {
  /** Where the server listens, once it does: until then no chat is given the MCP. */
  setPort: (port: number | null) => void;
  /** The chat a connection's secret belongs to; null for any other. */
  resolve: (token: string) => string | null;
  /**
   * One request from a chat's MCP process, on its connection `link` (any object that stands for it): a request the
   * call makes ends with the call (`action.cancel`) or the connection (`dropped`).
   */
  call: (
    chat: string,
    method: AgentMethod,
    params: unknown,
    link?: object,
  ) => Promise<AgentMethods[AgentMethod]["result"]>;
  /** The MCP's connection `link` closed, as when its process ends: what its calls still wait on ends as cancelled. */
  dropped: (link: object) => void;
  /** The MCP's connection `link` for `chat` opened: `push` tells its process something unasked (STORY-40). */
  connected: (chat: string, link: object, push: (frame: AgentPush) => void) => void;
  /** Whether `chat`'s agent has the browser tools; `on` switches them for that chat alone (STORY-40). */
  browserTools: (chat: string, on?: boolean) => Promise<{ on: boolean }>;
  /**
   * The app's settings were saved: chats' MCP processes list their tools again, and a chat whose browser tools are now
   * off is stopped. Resolves once it is.
   */
  settingsSaved: () => Promise<void>;
  /** Takes back an entry the chat's agent logged (the user's Undo). */
  undo: (chat: string, entry: string) => Promise<void>;
}
