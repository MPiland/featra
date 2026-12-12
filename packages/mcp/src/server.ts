import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { errorMessage, type BrowserReply } from "@featra/work-format";
import { ToolRefusal, TOOLS, type FeatraHost, type Tool } from "./tools.ts";

/** The server's name and version as an MCP client sees them. */
export const SERVER_INFO = { name: "featra", version: "0.0.0" } as const;

/**
 * The MCP server over `tools` and `host`; connect it to a transport (stdio in the app). The browser tools (STORY-40) are
 * listed only while the chat's are on, and when the server says they changed the agent is told to list them again. The
 * UAT tools (STORY-93) are listed only while the project has UAT on. Under Read only only the hand-in is (STORY-99).
 */
export function createMcpServer(host: FeatraHost, tools: readonly Tool[] = TOOLS): Server {
  const server = new Server(SERVER_INFO, { capabilities: { tools: { listChanged: true } } });
  /**
   * The tools the agent has now: the browser tools only while they are on, the UAT tools only with UAT on, and under
   * Read only only those marked for it.
   */
  async function listed(): Promise<readonly Tool[]> {
    // Fails closed: when Featra can't say, only what Read only allows is offered.
    if (await host.readOnly().catch(() => true)) return tools.filter((t) => t.readOnly);
    const browsing = tools.some((t) => t.browser) && (await host.browserTools().catch(() => false));
    const uat = tools.some((t) => t.uat) && (await host.uatTools().catch(() => false));
    return tools.filter((t) => (!t.browser || browsing) && (!t.uat || uat));
  }
  host.onToolsChanged(() => void server.sendToolListChanged().catch(() => {}));

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await listed()).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    const tool = (await listed()).find((t) => t.name === params.name);
    if (!tool) return reply(`No such tool: ${params.name}.`, true);
    try {
      return reply(await tool.run(params.arguments, host, extra.signal), false);
    } catch (err) {
      // A refusal is the agent's to fix; anything else (the server gone) is told plainly and is not retried here. A tool
      // says in `failed` how its errors start, so the prefix is added here and nowhere else.
      const text = err instanceof ToolRefusal && !tool.failed ? err.message : errorMessage(err);
      return reply(`${tool.failed ?? (err instanceof ToolRefusal ? "" : "Not logged.")} ${text}`.trim(), true);
    }
  });

  return server;
}

/** What the agent is told: text, then a screenshot as an image when the call took one. */
function reply(answer: string | BrowserReply, isError: boolean) {
  const { text, image } = typeof answer === "string" ? { text: answer, image: undefined } : answer;
  const content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[] = [
    { type: "text", text },
  ];
  if (image) content.push({ type: "image", data: image, mimeType: "image/png" });
  return { content, isError };
}
