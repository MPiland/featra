/**
 * A user message as the Claude adapter hands it to the Agent SDK (ADR 0018): its text, and from STORY-76 (ADR 0049) the
 * screenshots and details block of the annotations sent with it, as the Messages API takes them; from STORY-84 (ADR
 * 0058) the images attached to it and the attachments block naming its files.
 */
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AttachmentRules } from "@featra/work-format/attachment-files";
import type { ImageAttachment, ImageLimits } from "./provider.ts";

/** The Claude provider's name in the chat list, as the chat's problems and refusals name it too. */
export const CLAUDE_NAME = "Claude Code";

/**
 * The images a Claude message takes (STORY-76, ADR 0049), within the API's limits on what it is sent: 5 MB an image as
 * base64 (3.75 MB saved), 32 MB a request, and 2000 px a side once a request carries more than 20 images. The images of
 * earlier messages stay in the history each request carries, so every image keeps to 2000 px, and one message keeps
 * to 5 MB in all (6.7 MB as base64): three of the fullest messages fit in one request.
 */
export const CLAUDE_IMAGES: ImageLimits = {
  maxCount: 20,
  maxBytes: 3_750_000,
  maxTotalBytes: 5_000_000,
  maxSide: 2000,
};

/** The 32 MB a Messages API request carries: no file Claude reads in one piece can be larger. */
const CLAUDE_FILE_BYTES = 32 * 1024 * 1024;

/**
 * The files a Claude message takes (STORY-84, ADR 0058): what Claude Code's Read tool reads, which is text (a notebook
 * among it), images and PDFs; nothing else. Each up to `CLAUDE_FILE_BYTES` (a PDF is read in page ranges, text in line
 * ranges, so no other limit applies). An image within `CLAUDE_IMAGES`' size goes as an image; a larger one goes as a
 * copy scaled down to it, while the agent can still read the original at its path, as it reads every other file.
 */
export const CLAUDE_ATTACHMENTS: AttachmentRules = {
  agent: CLAUDE_NAME,
  kinds: { image: CLAUDE_FILE_BYTES, pdf: CLAUDE_FILE_BYTES, text: CLAUDE_FILE_BYTES },
  image: { maxSide: CLAUDE_IMAGES.maxSide, maxBytes: CLAUDE_IMAGES.maxBytes },
};

/**
 * The user's message as Claude takes it: its text alone; or, with annotations (STORY-76), its text when there is any,
 * then its images in order, each as base64, then the details block as a text block of its own.
 */
export const userMessage = (
  text: string,
  session: string | null,
  images: readonly ImageAttachment[] = [],
  details?: string,
): SDKUserMessage => ({
  type: "user",
  message: {
    role: "user",
    content:
      images.length || details !== undefined
        ? [
            ...(text.trim() ? [{ type: "text" as const, text }] : []),
            ...images.flatMap((i) =>
              i.data
                ? [{ type: "image" as const, source: { type: "base64" as const, media_type: i.mime, data: i.data } }]
                : [],
            ),
            ...(details === undefined ? [] : [{ type: "text" as const, text: details }]),
          ]
        : text,
  },
  parent_tool_use_id: null,
  session_id: session ?? "",
});
