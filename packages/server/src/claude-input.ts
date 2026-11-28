/**
 * A user message as the Claude adapter hands it to the Agent SDK (ADR 0018): its text, and from STORY-76 (ADR 0049) the
 * images sent with it, as the Messages API takes them.
 */
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ImageAttachment } from "./provider.ts";

/** The images a Claude message takes (STORY-76): the API's limits on one image and on images per request. */
export const CLAUDE_IMAGES = { maxCount: 20, maxBytes: 3_750_000 } as const;

/** The user's message as Claude takes it: its text alone, or its text then its images in order, each as base64. */
export const userMessage = (
  text: string,
  session: string | null,
  images: readonly ImageAttachment[] = [],
): SDKUserMessage => ({
  type: "user",
  message: {
    role: "user",
    content: images.length
      ? [
          { type: "text", text },
          ...images.flatMap((i) =>
            i.data
              ? [{ type: "image" as const, source: { type: "base64" as const, media_type: i.mime, data: i.data } }]
              : [],
          ),
        ]
      : text,
  },
  parent_tool_use_id: null,
  session_id: session ?? "",
});
