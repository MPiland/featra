/**
 * Sending a message to a chat, and the one step every send to a story session goes through (STORY-54): a turn is
 * claimed before it is admitted, so `message_session` and Resume racing for an idle session never put two messages in
 * one turn. The first to claim wins; the other is refused as busy.
 */
import { CHAT_MESSAGES, commentsBlock, errorMessage, type ChatEvent, type LineComment } from "@featra/work-format";
import { ChatError } from "./chat-error.ts";
import type { SentAnnotation } from "@featra/work-format/annotations";
import { attachedImages, filesBlock, type SentFile } from "./chat-files.ts";
import { annotationMessage, leftAfter } from "./chat-images.ts";
import type { ImageAttachment } from "./provider.ts";
import type { StoryRunner } from "./chat-stories.ts";
import type { Chat } from "./chat-state.ts";

export interface SendHost {
  chat: (id: string) => Chat;
  record: (c: Chat, event: ChatEvent) => void;
  stories: StoryRunner;
  log: (message: string) => void;
}

export function createSend({ chat, record, stories, log }: SendHost) {
  /** Chats with a turn being admitted that has not yet shown as running or queued. */
  const turning = new Set<string>();
  /** Working, being claimed, or its turn waiting for a slot. (A story that never started has no agent: its refusal says so.) */
  const busy = (c: Chat) => c.running || turning.has(c.id) || (c.summary.queued === true && c.agent !== null);

  return {
    /** Claims the chat's next turn; refused while one runs, waits or is being claimed. Call the result when admitted. */
    claim(c: Chat): () => void {
      if (busy(c)) throw new ChatError(CHAT_MESSAGES.busy);
      turning.add(c.id);
      return () => void turning.delete(c.id);
    },
    /**
     * Sends the user's message, starting the agent first if it isn't running. Its files (STORY-84) and annotations
     * (STORY-76) go apart from the text, as do its comments on changed lines (STORY-101): the images the agent takes,
     * then the attachments, comments and details blocks. The transcript shows the text as typed, the files, the
     * comments and the annotations' summaries.
     */
    send(
      id: string,
      text: string,
      images: readonly ImageAttachment[] = [],
      annotations: readonly SentAnnotation[] = [],
      files: readonly SentFile[] = [],
      comments: readonly LineComment[] = [],
    ) {
      const c = chat(id);
      // A subagent's transcript is read-only (STORY-55).
      if (c.summary.subagent) throw new ChatError(CHAT_MESSAGES.subagent);
      if (busy(c)) throw new ChatError(CHAT_MESSAGES.busy);
      if (c.events === null) throw new Error("Open the chat before sending to it.");
      const agent = c.agent;
      if (!agent) throw new ChatError(c.refusal ?? CHAT_MESSAGES.noProvider);
      // The attached images (STORY-84) go first; annotations' screenshots take what the agent's limits leave.
      const fileImages = attachedImages(files);
      const shots = annotationMessage(annotations, images, leftAfter(agent.images, fileImages));
      const notes = comments.length ? commentsBlock(comments) : null;
      const parts = [filesBlock(files), notes, shots.details].filter((p): p is string => p !== null);
      const sent = [...fileImages, ...shots.attached];
      const go = () => (parts.length === 0 ? agent.send(text) : agent.send(text, sent, parts.join("\n\n")));
      record(c, {
        type: "user",
        text,
        ...(files.length ? { attachments: files.map(({ name, path, kind }) => ({ name, path, kind })) } : {}),
        ...(shots.summaries.length ? { annotations: shots.summaries } : {}),
        ...(comments.length ? { comments: [...comments] } : {}),
      });
      // A story session's turn, any turn, holds one of the project's story slots, or waits for one (STORY-9 AC5).
      if (c.summary.story) {
        stories.turn(c, go).catch((err: unknown) => {
          log(`A story session's turn couldn't wait for a slot: ${errorMessage(err)}`);
          go();
        });
        return;
      }
      go();
    },
  };
}
