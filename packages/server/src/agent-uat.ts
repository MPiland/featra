/**
 * The Featra MCP calls of UAT (STORY-93): the Tester saves a feature's scenarios, and whether a chat's MCP lists
 * `save_scenarios` at all, which it does only while the project has UAT on. The save writes the feature's card, so only
 * the MCP's off switch applies, as for the Dev Lead's summary (agent-lead.ts): the read-only knowledge setting
 * withholds the whole MCP at `attach` anyway, and a call that still comes saves.
 */
import { parseScenariosInput, UAT_MESSAGES } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { UatService } from "./uat-service.ts";

export interface UatCallDeps {
  /** Why the MCP is off for the project, or null when it is on. */
  mcpRefusal: (dir: string) => Promise<string | null>;
  /** Saves a feature's scenarios for its Tester, and says whether a project has UAT on. Without it both are refused. */
  scenarios?: Pick<UatService, "save" | "on">;
}

export function createUatCalls({ mcpRefusal, scenarios }: UatCallDeps) {
  return {
    async save(chat: string, dir: string, params: unknown) {
      const off = await mcpRefusal(dir);
      if (off !== null) throw new ApiError(off);
      if (!scenarios) throw new ApiError(UAT_MESSAGES.noSave);
      const input = parseScenariosInput(params);
      if (!input.ok) throw new ApiError(input.error);
      return scenarios.save(dir, input.value, chat);
    },

    /**
     * Whether the chat's MCP lists `save_scenarios`: while the project has UAT on. With the MCP switched off under a
     * running chat it stays listed, so a call is told why it is refused rather than that there is no such tool.
     */
    async tools(dir: string): Promise<{ on: boolean }> {
      return { on: scenarios ? await scenarios.on(dir) : false };
    },
  };
}
