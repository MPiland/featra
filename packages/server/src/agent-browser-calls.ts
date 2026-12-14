/**
 * The agent socket's browser calls (STORY-40, ADR 0050): whether a chat's MCP lists the browser tools, the calls
 * themselves, and the push that tells a chat's MCP process its tools changed, so it asks its agent to list them again.
 */
import { BROWSER_AGENT_COPY, type AgentPush, type BrowserReply } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { BrowserAgent } from "./browser-agent.ts";
import { callName } from "./call-registry.ts";

export function createBrowserCalls(
  browser: BrowserAgent | undefined,
  /** Why the MCP is off for the project, or null when it is on. */
  mcpRefusal: (dir: string) => Promise<string | null>,
) {
  /** Each open MCP connection: its chat, and how to tell its process something unasked. */
  const sockets = new Map<object, { chat: string; push: (frame: AgentPush) => void }>();
  browser?.onChange((chat) => {
    for (const socket of sockets.values()) if (chat === null || socket.chat === chat) socket.push({ event: "tools" });
  });

  return {
    connected: (chat: string, link: object, push: (frame: AgentPush) => void): void => {
      sockets.set(link, { chat, push });
    },
    dropped(link: object): void {
      sockets.delete(link);
      browser?.dropped(link);
    },
    /** Whether the chat's MCP lists the browser tools: the MCP is on, and so are the chat's browser tools. */
    async tools(chat: string, dir: string): Promise<{ on: boolean }> {
      if (!browser || (await mcpRefusal(dir)) !== null) return { on: false };
      return { on: await browser.toolsOn(chat) };
    },
    async call(chat: string, dir: string, params: unknown, link: object): Promise<BrowserReply> {
      const off = await mcpRefusal(dir);
      if (off !== null) throw new ApiError(off);
      if (!browser) throw new ApiError(BROWSER_AGENT_COPY.off);
      return browser.call(chat, params, { link, call: callName(params) });
    },
    cancel(params: unknown, link: object): null {
      browser?.cancel({ link, call: callName(params) });
      return null;
    },
    /** The user's switch for one chat (the chat's header), or what it is in effect now. */
    async switch(chat: string, on: boolean | undefined): Promise<{ on: boolean }> {
      if (!browser) return { on: false };
      return { on: on === undefined ? await browser.toolsOn(chat) : await browser.setChat(chat, on) };
    },
    /**
     * The app's or a project's settings were saved: every chat's MCP lists its tools again, as the knowledge setting
     * decides what it lists (STORY-99), and the browser tools follow theirs (which tells every chat itself).
     */
    async settingsSaved(): Promise<void> {
      if (browser) return browser.settingsSaved();
      for (const socket of sockets.values()) socket.push({ event: "tools" });
    },
  };
}
