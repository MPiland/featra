/** Starting a new chat on a role (ADR 0018): its agent made at once, the chat saved and listed. */
import { CHAT_MESSAGES, newSummary, type ProviderId } from "@featra/work-format";
import type { createAgentFactory } from "./chat-agent.ts";
import { ChatError } from "./chat-error.ts";
import type { ChatManager } from "./chat-manager-types.ts";
import { restored, type Chat } from "./chat-state.ts";
import type { ProviderAdapter } from "./provider.ts";
import type { RoleRegistry } from "./role-registry.ts";

export interface ChatStartHost {
  chats: Map<string, Chat>;
  roles: Pick<RoleRegistry, "get">;
  provider: (id: ProviderId) => ProviderAdapter | undefined;
  agentFor: ReturnType<typeof createAgentFactory>;
  newId: () => string;
  now: () => Date;
  save: () => void;
  listChanged: (dir: string) => void;
}

/** Starts a chat on the project's role `roleId`, for `card` if given; refused for a role or provider there isn't. */
export function chatStarter(host: ChatStartHost): ChatManager["start"] {
  return async (dir, roleId, card) => {
    const role = await host.roles.get(dir, roleId);
    if (!role) throw new ChatError(CHAT_MESSAGES.unknownRole);
    const adapter = host.provider(role.provider);
    if (!adapter) throw new ChatError(CHAT_MESSAGES.noProvider);
    const id = host.newId();
    const c = restored(id, dir, newSummary(id, role.provider, role, host.now().toISOString(), card), null);
    c.events = [];
    c.agent = host.agentFor(c, adapter, role);
    host.chats.set(id, c);
    host.save();
    host.listChanged(dir);
    return id;
  };
}
