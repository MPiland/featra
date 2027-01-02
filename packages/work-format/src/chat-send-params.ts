/** The params of `chat.send`: the message, and what goes with it (STORY-76, STORY-84, STORY-101). */
import { readSentAnnotations, type SentAnnotation } from "./annotation-page.ts";
import { ATTACHMENT_LIMITS } from "./attachments.ts";
import { chatParams } from "./chat-events.ts";
import { commentsRefusal, linesRefusal, readLineComments, type LineComment } from "./line-comments.ts";
import { isRecord } from "./utils/guards.ts";

const str = (v: unknown): v is string => typeof v === "string";

/** A message's attached files' paths, as `chat.send` takes them (STORY-84); null when they aren't. */
function readPaths(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > ATTACHMENT_LIMITS.count) return null;
  const paths = raw as unknown[];
  return paths.every((p): p is string => str(p) && p.length > 0 && p.length <= ATTACHMENT_LIMITS.path) ? paths : null;
}

/** The params of `chat.send`. */
export interface ChatSendParams {
  id: string;
  text: string;
  annotations?: SentAnnotation[];
  attachments?: string[];
  comments?: LineComment[];
}

/**
 * The `{ id, text, annotations?, attachments?, comments? }` params of `chat.send`, or null. `annotations` (STORY-76),
 * the paths of `attachments` (STORY-84) and `comments` on changed lines (STORY-101) go with the message, apart from
 * its text, which may then be blank; without any, blank text is not a message. Each names a file's path: the server
 * takes only those in its attachments folder.
 */
export function chatSendParams(params: unknown): ChatSendParams | null {
  const chat = chatParams(params);
  if (!chat || !isRecord(params) || !str(params.text)) return null;
  const annotations = params.annotations === undefined ? [] : readSentAnnotations(params.annotations);
  const attachments = params.attachments === undefined ? [] : readPaths(params.attachments);
  const comments = params.comments === undefined ? [] : readLineComments(params.comments);
  // The Changes pane and the composer said so before (STORY-101): this holds for any other client.
  if (comments && (commentsRefusal(comments) ?? comments.find((c) => linesRefusal(c.lines)))) return null;
  if (!annotations || !attachments || !comments) return null;
  if (!params.text.trim() && annotations.length + attachments.length + comments.length === 0) return null;
  return {
    ...chat,
    text: params.text,
    ...(annotations.length ? { annotations } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(comments.length ? { comments } : {}),
  };
}
