/**
 * STORY-99 (review): the MCP's Read only check fails closed. When Featra can't say whether Read only is on (the server
 * gone, an unexpected answer), the agent is offered the hand-in alone, never every tool. The real MCP server and tools
 * over an in-memory transport; only Featra's side of the socket, which fails here, is faked.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { HAND_IN_TOOL } from "@featra/work-format";
import { createMcpServer } from "../src/server.ts";
import type { FeatraHost } from "../src/tools.ts";

/** A host whose every call to Featra fails, as when the server went away. */
const gone = new Proxy({} as FeatraHost, {
  get: (_, key) => (key === "onToolsChanged" ? () => {} : () => Promise.reject(new Error("Featra went away."))),
});

it("offers only the hand-in when Featra can't say whether Read only is on", async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(gone).connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual([HAND_IN_TOOL]);
  const refused = await client.callTool({ name: "update_card", arguments: {} });
  expect(refused.isError).toBe(true);
  await client.close();
});
