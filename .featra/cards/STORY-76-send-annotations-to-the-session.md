---
id: STORY-76
type: story
title: Send annotations to the session
status: In Progress
parent: FEAT-10
order: 3
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: claude/story-76-send-annotations
pr: https://github.com/MPiland/featra/pull/97
created: 2026-11-27T12:00:00Z
history:
  - at: 2026-11-27T12:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-28T15:40:15Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-11-28T17:10:00Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-11-28T18:13:42Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-11-28T18:13:42Z
    field: status
    from: In Review
    to: Done
    by: user
  - at: 2026-11-28T19:02:01Z
    field: sent-back
    from: null
    to: "I was hoping it was more like Codex where the attachment carries the information … it doesn't put anything in the prompt. It's just attachments."
    by: user
  - at: 2026-11-28T19:02:01Z
    field: status
    from: Done
    to: In Progress
    by: user
---

## Description

As a builder, I send my annotations as one message to the session working on what I'm previewing, and check it before it goes.

## Acceptance criteria

- [x] Send targets the session tied to the preview: the story's session, or the Dev Lead's chat for a feature. A picker switches to any other chat in the project (test: packages/client/test/annotation-send.test.ts::the chat Send is tied to > is a story's latest session, from its card; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the story's last session in the chat list when its card names none that is listed; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the Dev Lead chat that drafted a feature, or else the one its stories' sessions nest under; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is none when no chat is tied yet: the user picks one; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is never a subagent; packages/client/test/annotation-send.test.ts::the chats the picker offers > are every chat in the project but subagents, by name, with a story session's story; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > is tied to the story's session, and offers every other chat in the project; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > goes to the chat picked instead, which opens with the draft in its composer; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > asks for a chat when none is tied yet; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations drafted into the story's session, sent with their screenshots, or to another chat)
- [ ] Send puts one "N annotations" chip, with a comment icon, in the target chat's composer and opens that chat; the text box stays empty for the user's own words. Nothing is sent until you send it
- [ ] Hovering or focusing the chip opens a card with a row per annotation: its screenshot thumbnail, the element's kind, the element's text (muted, as plain text), and the comment, with edit and delete. Editing changes the comment, delete removes that annotation, and the chip's ✕ removes them all. The chip and card work by keyboard and have accessible names
- [ ] A second Send into the same composer adds to the same chip, numbered on: never a second chip
- [ ] The sent message carries the user's text, then one screenshot per annotation with its numbered marker drawn in, then the annotations' details (number, comment, address, viewport and device, selector, DOM snippet, key styles, console errors, source hint) as a separate block, with what the page wrote fenced and labelled as data. Nothing is added to what the user typed
- [ ] In the thread, the sent message shows the user's text, the screenshots as thumbnails and the "N annotations" chip; the chip opens a read-only card of each annotation's kind, text and comment. The details block isn't shown as text
- [x] When the message is sent, its annotations clear from the page (test: packages/client/test/components/send-annotations.test.tsx::AC3: the annotations sent clear from the page > takes them from the pane as Send drafts them: a pane beside the session it sends to shows none left; apps/desktop/test/annotation-files.test.ts::taking a pane's annotations > empties the pane's list and hands over what it held, with the screenshots' files; apps/desktop/test/annotation-files.test.ts::taking a pane's annotations > gives nothing, and saves nothing, for an empty list or a pane that is gone; apps/desktop/test/browser-pane-life.test.ts::Send's take (STORY-76) > takes from the window's own pane by key, and from no other; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations drafted into the story's session, sent with their screenshots, or to another chat)
- [x] If the target's agent can't take images, the screenshots are saved to files and the message lists their paths (test: packages/server/test/chat-images.test.ts::which images go to the agent > lists each image's file when the agent takes no images (AC4); packages/server/test/chat-images.test.ts::a message sent with images > lists the images' files in the text for an agent that takes no images (AC4); packages/server/test/chat-images.test.ts::which images go to the agent > lists an image over the agent's count or size, or too large to read, and attaches the rest)

## Tasks

- [x] Desktop: take a pane's annotations by key over IPC, save their screenshots as files, sweep old ones
- [x] Client: the draft (numbered, comment quoted, captured details fenced as data), the target and picker, Send in the pane
- [x] Client: drafts into any chat's composer, with screenshot thumbnails; a draft-only composer for story sessions
- [x] Protocol and server: chat.send with image paths, read only from the attachments folder; images per provider, else listed by path
- [x] Claude: text then base64 image blocks; the transcript reads such a prompt back
- [x] Tests, journey and screens; ADR 0049
- [x] Review of PR #97: drafts kept per chat until sent or discarded; a second Send numbered on with unique screenshot names; a removed screenshot's line; Claude's total bytes and 2000 px side; lazy reads; link refusal tests; files under 300 lines
- [ ] Sent back: annotations as attachments, not prompt text. The composer chip and its editable card; joined Sends
- [ ] Sent back: chat.send carries the annotations; the server sends text, marked screenshots, then the details block
- [ ] Sent back: the thread shows the screenshots and the chip with its read-only card, from live events and history
- [ ] Sent back: tests, journey and screens (feat10-send-chip.png, feat10-send-thread.png); ADR 0049

## Notes

Shaped with the user on 2026-11-27. Send takes the annotations from the page as it drafts them; the draft is then the message (Discard drops it).
