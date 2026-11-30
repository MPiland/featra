/**
 * A story session's opening brief (STORY-77): the first message Featra sends a story's agent starts with this line, and
 * the chat shows that message collapsed to the story it names. Kept apart from story-start.ts so the app can read it
 * without the card format.
 */

/** The brief's first line, before the card: "You are working on STORY-9, "Title". Its card:". */
export const briefOpening = (id: string, title: string): string => `You are working on ${id}, "${title}". Its card:`;

const OPENING = /^You are working on ([A-Z]+-\d+), "(.*)"\. Its card:(?:\n|$)/;

/** The story a brief names, or null when `text` isn't a story's opening brief. */
export function storyBrief(text: string): { id: string; title: string } | null {
  const m = OPENING.exec(text);
  return m?.[1] && m[2] !== undefined ? { id: m[1], title: m[2] } : null;
}
