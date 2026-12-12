/**
 * The Featra MCP calls of UAT (STORY-93, STORY-95): the Tester saves a feature's scenarios, or picks its follow-up run
 * with `mark_affected`; the Dev Lead puts a failure somewhere with `route_failure`, and says where feedback went with
 * `route_feedback`. And whether a chat's MCP lists these tools at all, which it does only while the project has UAT on.
 * Each writes the feature's card, so only the MCP's off switch applies, as for the Dev Lead's summary (agent-lead.ts):
 * under the read-only knowledge setting the MCP lists only the hand-in (STORY-99), and a call that still comes is
 * answered.
 * Who may make each call (the feature's Tester, or its Dev Lead) is checked where it is written (uat-service.ts).
 */
import {
  parseMarkAffected,
  parseRouteFailure,
  parseRouteFeedback,
  parseScenariosInput,
  UAT_MESSAGES,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { UatService } from "./uat-service.ts";

export interface UatCallDeps {
  /** Why the MCP is off for the project, or null when it is on. */
  mcpRefusal: (dir: string) => Promise<string | null>;
  /** Writes what UAT's tools give, and says whether a project has UAT on. Without it every call is refused. */
  scenarios?: Pick<UatService, "save" | "on" | "routeFailure" | "routeFeedback" | "markAffected">;
}

export type UatCall = "uat.scenarios" | "uat.routeFailure" | "uat.routeFeedback" | "uat.markAffected";

/** The input checked, or the refusal saying what to fix. */
function checked<T>(parsed: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!parsed.ok) throw new ApiError(parsed.error);
  return parsed.value;
}

export function createUatCalls({ mcpRefusal, scenarios }: UatCallDeps) {
  return {
    /** Call `method` by the chat `chat` in project `dir`; what the agent is told. */
    async call(method: UatCall, chat: string, dir: string, params: unknown) {
      const off = await mcpRefusal(dir);
      if (off !== null) throw new ApiError(off);
      if (!scenarios) throw new ApiError(UAT_MESSAGES.noSave);
      const calls: Record<UatCall, () => Promise<{ feature: string; message: string }>> = {
        "uat.scenarios": () => scenarios.save(dir, checked(parseScenariosInput(params)), chat),
        "uat.routeFailure": () => scenarios.routeFailure(dir, checked(parseRouteFailure(params)), chat),
        "uat.routeFeedback": () => scenarios.routeFeedback(dir, checked(parseRouteFeedback(params)), chat),
        "uat.markAffected": () => scenarios.markAffected(dir, checked(parseMarkAffected(params)), chat),
      };
      return calls[method]();
    },

    /**
     * Whether the chat's MCP lists the UAT tools: while the project has UAT on. With the MCP switched off under a
     * running chat they stay listed, so a call is told why it is refused rather than that there is no such tool.
     */
    async tools(dir: string): Promise<{ on: boolean }> {
      return { on: scenarios ? await scenarios.on(dir) : false };
    },
  };
}
