import { CHAT_COPY } from "../../chats.ts";

/**
 * A story session's opening brief (STORY-77): collapsed to the story it names, the full text one click away. The text
 * is the card and the Dev Lead's notes as the agent was given them, so it shows as written.
 */
export function StoryBrief({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <details className="chat-brief">
      <summary>{CHAT_COPY.brief(id, title)}</summary>
      <div className="chat-brief-text">{text}</div>
    </details>
  );
}
