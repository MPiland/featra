/** A chat's browser tools switch (STORY-40), as the client asks the server about it. */
import { errorMessage, isRecord } from "@featra/work-format/guards";
import type { ServerClient } from "./server-client.ts";

/** Whether a chat has the browser tools, or why it couldn't be had. */
export type BrowserToolsResult = { ok: true; on: boolean } | { ok: false; error: string };

/** Whether chat `id`'s agent has the browser tools; with `on`, switches them for that chat alone. */
export const serverBrowserTools =
  (server: ServerClient) =>
  (id: string, on?: boolean): Promise<BrowserToolsResult> =>
    server.call("chat.browserTools", on === undefined ? { id } : { id, on }).then(
      (r): BrowserToolsResult =>
        isRecord(r) && typeof r.on === "boolean" ? { ok: true, on: r.on } : { ok: false, error: "No answer." },
      (err: unknown): BrowserToolsResult => ({ ok: false, error: errorMessage(err) }),
    );
