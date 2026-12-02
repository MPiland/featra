/** The params of `chat.send`: the message, and what goes with it (STORY-76, STORY-84). */
import { readSentAnnotations, type SentAnnotation } from "./annotation-page.ts";
import { ATTACHMENT_LIMITS } from "./attachments.ts";
import { chatParams } from "./chat-events.ts";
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
}

/**
 * The `{ id, text, annotations?, attachments? }` params of `chat.send`, or null. `annotations` (STORY-76) and the
 * paths of `attachments` (STORY-84) go with the message, apart from its text, which may then be blank; without either,
 * blank text is not a message. Each names a file's path: the server takes only those in its attachments folder.
 */
export function chatSendParams(params: unknown): ChatSendParams | null {
  const chat = chatParams(params);
  if (!chat || !isRecord(params) || !str(params.text)) return null;
  const annotations = params.annotations === undefined ? [] : readSentAnnotations(params.annotations);
  const attachments = params.attachments === undefined ? [] : readPaths(params.attachments);
  if (!annotations || !attachments) return null;
  if (!params.text.trim() && annotations.length === 0 && attachments.length === 0) return null;
  return {
    ...chat,
    text: params.text,
    ...(annotations.length ? { annotations } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
}
