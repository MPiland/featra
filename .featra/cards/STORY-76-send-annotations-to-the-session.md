---
id: STORY-76
type: story
title: Send annotations to the session
status: Done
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
---

## Description

As a builder, I send my annotations as one message to the session working on what I'm previewing, and check it before it goes.

## Acceptance criteria

- [x] Send targets the session tied to the preview: the story's session, or the Dev Lead's chat for a feature. A picker switches to any other chat in the project (test: packages/client/test/annotation-send.test.ts::the chat Send is tied to > is a story's latest session, from its card; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the story's last session in the chat list when its card names none that is listed; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the Dev Lead chat that drafted a feature, or else the one its stories' sessions nest under; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is none when no chat is tied yet: the user picks one; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is never a subagent; packages/client/test/annotation-send.test.ts::the chats the picker offers > are every chat in the project but subagents, by name, with a story session's story; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > is tied to the story's session, and offers every other chat in the project; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > goes to the chat picked instead, which opens with the draft in its composer; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > asks for a chat when none is tied yet; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations drafted into the story's session, sent with their screenshots, or to another chat)
- [x] Send puts one draft in the target chat's composer and opens that chat: each annotation numbered, with its comment and captured details, and its screenshot attached. Nothing is sent until you send it (test: packages/client/test/components/send-annotations.test.tsx::AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it > opens the story's session with one draft: each annotation numbered, its comment and details, its screenshot; packages/client/test/components/send-annotations.test.tsx::AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it > sends the draft as the user leaves it, with its screenshots, when they send it; packages/client/test/components/send-annotations.test.tsx::AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it > sends without a screenshot the user removed; packages/client/test/components/send-annotations.test.tsx::AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it > drops the draft on Discard, and sends nothing; packages/client/test/components/send-annotations.test.tsx::AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it > keeps the draft in the composer when the server refuses it, with why; packages/client/test/annotation-draft.test.ts::the draft of a Send > numbers each annotation, quotes its comment, and gives every captured detail in a fenced block; packages/client/test/annotation-draft.test.ts::the draft of a Send > numbers several in order, with each screenshot as an image, and says why one has none; packages/client/test/annotation-draft.test.ts::the draft of a Send > gives a region, each of several elements, and no console errors; packages/client/test/annotation-draft.test.ts::the draft of a Send > keeps the page's text inside its block, even text that tries to close it and give orders; packages/client/test/annotation-draft.test.ts::the draft of a Send > is only the header for an empty Send; packages/client/test/annotation-draft.test.ts::fenced > uses three backticks, or one more than the longest run inside; packages/client/test/components/send-annotations.test.tsx::AC2: the draft waits in the chat until it is sent or discarded > is still there, with its screenshots, after the user opens another chat and comes back; packages/client/test/components/send-annotations.test.tsx::AC2: the draft waits in the chat until it is sent or discarded > takes a second Send after the first: numbered on, under one header, each screenshot named apart; packages/client/test/composer-drafts.test.ts::two Sends into one chat > read as one draft: one header, numbered on, every screenshot named apart; packages/client/test/composer-drafts.test.ts::two Sends into one chat > numbers from 1 again once the draft is sent or discarded; packages/client/test/composer-drafts.test.ts::two Sends into one chat > puts nothing when the pane had nothing to take; packages/client/test/composer-drafts.test.ts::a chat's unsent draft > is kept until it is emptied, and each chat has its own; packages/client/test/composer-drafts.test.ts::a chat's unsent draft > takes a Send after what the user already typed, and marks it landed until its composer has shown it; packages/client/test/composer-drafts.test.ts::a chat's unsent draft > tells the chat's watchers of each change, and stops when they unsubscribe; packages/client/test/annotation-draft.test.ts::a Send into a draft that already holds annotations > numbers on from those before it, under the one header the draft already has; packages/client/test/annotation-draft.test.ts::a Send into a draft that already holds annotations > counts the annotations of a first Send; packages/client/test/annotation-draft.test.ts::removing a screenshot from the draft > drops the image, and its annotation's screenshot line says it was removed; packages/client/test/annotation-draft.test.ts::removing a screenshot from the draft > changes only the screenshot line, not text the user wrote that names the file; apps/desktop/test/annotation-files.test.ts::Send's screenshots > are numbered on from `first`, for a Send into a draft that already holds annotations; apps/desktop/test/browser-pane-life.test.ts::Send's take (STORY-76) > names the screenshots on from the number the window gives, and from 1 for anything else; apps/desktop/test/annotation-files.test.ts::Send's screenshots > are saved in order into one new folder under the attachments, named as the draft numbers them; apps/desktop/test/annotation-files.test.ts::Send's screenshots > give null for an annotation without a screenshot, or one that isn't a PNG, and keep the others' numbers; apps/desktop/test/annotation-files.test.ts::Send's screenshots > make no folder when no annotation has a screenshot; apps/desktop/test/annotation-files.test.ts::Send's screenshots > log and give nulls when the folder can't be made; apps/desktop/test/annotation-files.test.ts::the sweep > removes Send folders older than the keep window and keeps newer ones; apps/desktop/test/annotation-files.test.ts::the sweep > does nothing when there is no attachments folder yet; packages/server/test/chat-images.test.ts::reading the images the window sent > reads each PNG in the attachments folder, in order; packages/server/test/chat-images.test.ts::reading the images the window sent > reads the bytes only of the images the agent will take; packages/server/test/chat-images.test.ts::reading the images the window sent > reads nothing, and needs no folder, for a message without images; packages/server/test/chat-images.test.ts::reading the images the window sent > refuses a file link in the folder that points out of it; packages/server/test/chat-images.test.ts::reading the images the window sent > refuses any image when the app has no attachments folder; packages/server/test/chat-images.test.ts::which images go to the agent > attaches every image an agent that takes images can take, and says so after the text; packages/server/test/chat-images.test.ts::which images go to the agent > lists an image over the agent's count or size, or too large to read, and attaches the rest; packages/server/test/chat-images.test.ts::which images go to the agent > lists an image over the agent's sides, without a size, or past its total bytes, and attaches the rest; packages/server/test/chat-images.test.ts::which images go to the agent > leaves a message without images as it is; packages/server/test/chat-images.test.ts::which images go to the agent > keeps Claude's limits within what its API takes; packages/server/test/chat-images.test.ts::a message sent with images > gives Claude the text, then each image as a base64 PNG, and the transcript shows what was sent (AC2); packages/server/test/chat-images.test.ts::a message sent with images > sends a message without images as plain text, as before; packages/server/test/ws-chat-images.test.ts::chat.send with images > sends the text with each image read from the data folder, and refuses one from anywhere else; packages/server/test/claude-transcript.test.ts::claudeHistory: a session file read back as chat events > gives a prompt sent with images as its text, the images left out (STORY-76); packages/work-format/test/chat.test.ts::the chat protocol (ADR 0015, ADR 0018) > checks the paths of the images a message is sent with (STORY-76); apps/desktop/e2e/send-annotations.spec.ts::Send: annotations drafted into the story's session, sent with their screenshots, or to another chat)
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

## Notes

Shaped with the user on 2026-11-27. Send takes the annotations from the page as it drafts them; the draft is then the message (Discard drops it).
