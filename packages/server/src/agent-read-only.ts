/**
 * What a project's knowledge setting keeps its agents from doing (STORY-99, ADR 0067). Read only proposes rather than
 * writes: the MCP is offered, and lists only `hand_in_knowledge` (the MCP asks `knowledge.readOnly`), whose changes
 * wait for the user in the Inbox. The server holds the line whatever the MCP lists: under Read only every agent call
 * but those two is refused (`readOnlyGate`), and a call that writes says itself why.
 */
import type { AgentMethod, KnowledgePermission } from "@featra/work-format";
import { AGENT_MESSAGES } from "./agent-messages.ts";

/** The agent calls Read only lets through: the hand-in, and asking whether Read only is on. */
export const UNDER_READ_ONLY: ReadonlySet<AgentMethod> = new Set<AgentMethod>([
  "knowledge.handIn",
  "knowledge.readOnly",
]);

/** The calls that refuse Read only themselves, each saying why (agent-bridge.ts): the gate leaves them to it. */
export const OWN_REFUSAL: ReadonlySet<AgentMethod> = new Set<AgentMethod>([
  "cards.draft",
  "feature.start",
  "story.spawn",
  "card.update",
  "log.append",
]);

/**
 * Why agents may not write to the project in `dir`: the MCP is off, or its knowledge setting is read-only, which keeps
 * agents from writing anything (logs and drafted cards alike) but their hand-in. `readOnly` says why for that call.
 */
export function readOnlyRefusal(
  knowledge: (dir: string) => Promise<KnowledgePermission>,
  mcpRefusal: (dir: string) => Promise<string | null>,
) {
  return async (dir: string, readOnly: string = AGENT_MESSAGES.readOnly): Promise<string | null> =>
    (await mcpRefusal(dir)) ?? ((await knowledge(dir)) === "read-only" ? readOnly : null);
}

/** Whether Read only refuses agent call `method` in the project in `dir`; read each call, so Settings applies. */
export function readOnlyGate(knowledge: (dir: string) => Promise<KnowledgePermission>) {
  return async (method: AgentMethod, dir: string): Promise<boolean> =>
    !UNDER_READ_ONLY.has(method) && !OWN_REFUSAL.has(method) && (await knowledge(dir)) === "read-only";
}
