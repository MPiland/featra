---
id: STORY-76
type: story
title: Send annotations to the session
status: In Review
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
  - at: 2026-11-28T19:36:29Z
    field: status
    from: In Progress
    to: In Review
    by: developer
---

## Description

As a builder, I send my annotations as one message to the session working on what I'm previewing, and check it before it goes.

## Acceptance criteria

- [x] Send targets the session tied to the preview: the story's session, or the Dev Lead's chat for a feature. A picker switches to any other chat in the project (test: packages/client/test/annotation-send.test.ts::the chat Send is tied to > is a story's latest session, from its card; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the story's last session in the chat list when its card names none that is listed; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is the Dev Lead chat that drafted a feature, or else the one its stories' sessions nest under; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is none when no chat is tied yet: the user picks one; packages/client/test/annotation-send.test.ts::the chat Send is tied to > is never a subagent; packages/client/test/annotation-send.test.ts::the chats the picker offers > are every chat in the project but subagents, by name, with a story session's story; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > is tied to the story's session, and offers every other chat in the project; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > goes to the chat picked instead, which opens with the annotations in its composer; packages/client/test/components/send-annotations.test.tsx::AC1: Send goes to the session tied to the preview, and a picker changes it > asks for a chat when none is tied yet; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] Send puts one "Annotations · N" chip in the target chat's composer and opens that chat; the text box stays empty for the user's own words. Nothing is sent until you send it (test: packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > opens the story's session with one chip of every annotation, and leaves the box empty; packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > drops the draft on Discard, and sends nothing; packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > keeps the draft in the composer when the server refuses it, with why; packages/client/test/components/send-annotations.test.tsx::AC2: the draft waits in the chat until it is sent or discarded > is still there, chip and text, after the user opens another chat and comes back; packages/client/test/composer-drafts.test.ts::a chat's unsent draft > keeps what the user already typed when a Send lands, and marks it landed until its composer has shown it; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] Hovering or focusing the chip opens a card with a row per annotation: its screenshot thumbnail, the element's kind, the element's text (muted, as plain text), and the comment, with edit and delete. Editing changes the comment, delete removes that annotation, and the chip's ✕ removes them all. The chip and card work by keyboard and have accessible names (test: packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > opens the chip's card on hover and on focus: each annotation's screenshot, kind, text and comment; packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > edits a comment and deletes an annotation from the card, by keyboard, and sends what is left; packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > removes every annotation with the chip's ✕, and sends nothing; packages/client/test/annotation-draft.test.ts::a draft's annotations, as the user changes them > change one comment, or delete one, and leave the others and the text as they were; packages/work-format/test/annotation-details.test.ts::an annotation as the chip shows it > names the element's kind by its tag, and a region as a region; packages/work-format/test/annotation-details.test.ts::an annotation as the chip shows it > gives the element's text from its markup, as text, on one line and cut to fit; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] A second Send into the same composer adds to the same chip, numbered on: never a second chip (test: packages/client/test/components/send-annotations.test.tsx::AC2: the draft waits in the chat until it is sent or discarded > joins a second Send to the same chip, numbered on, each screenshot its own; packages/client/test/composer-drafts.test.ts::two Sends into one chat > join one set of annotations: numbered on, every screenshot named apart, the box left empty; packages/client/test/composer-drafts.test.ts::two Sends into one chat > numbers on from the highest left after one is deleted, never giving a number twice; packages/client/test/annotation-draft.test.ts::a draft's annotations, as the user changes them > number the next Send on from the highest, so a deleted number is never given again; apps/desktop/test/annotation-files.test.ts::Send's screenshots > are numbered on from `first`, for a Send into a draft that already holds annotations)
- [x] The sent message carries the user's text, then one screenshot per annotation with its numbered marker drawn in, then the annotations' details as a separate block, with what the page wrote fenced and labelled as data. Nothing is added to what the user typed (test: packages/client/test/components/send-annotations.test.tsx::AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it > sends the text as typed and each annotation as an attachment: its number, comment, screenshot and page; packages/client/test/annotation-draft.test.ts::a draft's annotations, as the user changes them > go to chat.send with each screenshot's path, not its picture; packages/server/test/chat-images.test.ts::a message sent with annotations > gives Claude the typed text, then each screenshot as a base64 PNG, then the details block (AC4); packages/server/test/chat-images.test.ts::a message sent with annotations > sends annotations without typed text as screenshots and details alone; packages/server/test/chat-images.test.ts::which screenshots go to the agent > attaches every screenshot an agent that takes images can take, and names each in the details block; packages/server/test/ws-chat-images.test.ts::chat.send with annotations > sends the text, each screenshot read from the data folder, and the details, and refuses one from elsewhere; apps/desktop/test/annotation-files.test.ts::each screenshot's marker > is drawn in as it is saved, numbered as the draft numbers it, at the page's pixel ratio; apps/desktop/test/marker-image.test.ts::a sent screenshot's marker > outlines the shot in the marker's blue, as wide as the page's outline; apps/desktop/test/marker-image.test.ts::a sent screenshot's marker > draws the badge in blue with a white border, its number in white; packages/work-format/test/annotation-details.test.ts::the details block > fences the page's text so a run of backticks in it can't close the block; packages/work-format/test/chat.test.ts::the chat protocol (ADR 0015, ADR 0018) > checks the annotations a message is sent with, which may go without text (STORY-76); apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] In the thread, the sent message shows the user's text, the screenshots as thumbnails and the "Annotations · N" chip; the chip opens a read-only card of each annotation's kind, text and comment. The details block isn't shown as text (test: packages/client/test/components/sent-annotations.test.tsx::AC2: a message sent with annotations, in the thread > shows the text, each marked screenshot, and the chip; packages/client/test/components/sent-annotations.test.tsx::AC2: a message sent with annotations, in the thread > has a read-only card: kind, text and comment, with no screenshots and no Edit, Delete or ✕; packages/client/test/components/sent-annotations.test.tsx::AC2: a message sent with annotations, in the thread > never shows the details the agent was given; packages/client/test/components/sent-annotations.test.tsx::AC2: a message sent with annotations, in the thread > shows no empty message when the user sent the annotations alone; packages/client/test/components/sent-annotations.test.tsx::AC2: a message with annotations from the chat's history > shows the same read-only chip, with no page text for an external site; packages/server/test/claude-transcript.test.ts::claudeHistory: a session file read back as chat events > gives a prompt sent with annotations as its text and their summaries, never the details as text (STORY-76); packages/server/test/chat-image-thread.test.ts::a sent screenshot for the thread > is read as a PNG data URL from the attachments folder; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] When the message is sent, its annotations clear from the page (test: packages/client/test/components/send-annotations.test.tsx::AC3: the annotations sent clear from the page > takes them from the pane as Send puts them in the composer: a pane beside the session shows none left; apps/desktop/test/annotation-files.test.ts::taking a pane's annotations > empties the pane's list and hands over what it held, with the screenshots' files; apps/desktop/test/annotation-files.test.ts::taking a pane's annotations > gives nothing, and saves nothing, for an empty list or a pane that is gone; apps/desktop/test/browser-pane-life.test.ts::Send's take (STORY-76) > takes from the window's own pane by key, and from no other; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] If the target's agent can't take images, the screenshots are saved to files and the message lists their paths (test: packages/server/test/chat-images.test.ts::which screenshots go to the agent > names each screenshot by its path, unattached, when the agent takes no images (AC4); packages/server/test/chat-images.test.ts::a message sent with annotations > names the screenshots' files in the details block for an agent that takes no images (AC4); packages/server/test/chat-images.test.ts::which screenshots go to the agent > names one over the agent's count or size, or too large to read, unattached, and attaches the rest)
- [x] What Featra measured always goes in the details: selector, tag, role, box, viewport, the address without its query or fragment, the source hint, and computed styles from one fixed list, any value with a string or url() dropped (test: packages/work-format/test/annotation-details.test.ts::the details block > lists what Featra measured first, with the address's query and fragment dropped; packages/work-format/test/annotation-sources.test.ts::a computed style > is kept when it is a number, length, colour or keyword on the list; packages/work-format/test/annotation-sources.test.ts::a computed style > is dropped when it holds a quoted string or url(), whatever the property; packages/work-format/test/annotation-sources.test.ts::a computed style > is dropped when the property isn't on the list: content, font-family, quotes, background-image; packages/work-format/test/annotation-sources.test.ts::a computed style > is read this way wherever an element is read; packages/work-format/test/annotation-sources.test.ts::a page's address > drops the query and the fragment; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] What the page wrote (the element's text and markup, console messages) goes only for a page on the user's own dev server (a loopback host, as Featra's previews are), decided from the page's address by its host, never by what the text says; look-alike hosts are external (test: packages/work-format/test/annotation-sources.test.ts::a page on the user's own dev server > is a loopback host: %s; packages/work-format/test/annotation-sources.test.ts::a page on the user's own dev server > is not, so it is external: %s; packages/work-format/test/annotation-details.test.ts::the details block > gives what a local or preview page wrote under its own label and fence, after the measured fields; apps/desktop/e2e/send-annotations.spec.ts::Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat)
- [x] For any other page, what it wrote is left out and one plain line says so (test: packages/work-format/test/annotation-details.test.ts::the details block > leaves out what an external page wrote, and says so in one line; packages/client/test/components/sent-annotations.test.tsx::AC2: a message with annotations from the chat's history > shows the same read-only chip, with no page text for an external site)
- [x] A details block read back (from a session's history) gives the thread the same summaries, with page text only where it was sent, and anything malformed is refused whole (test: packages/work-format/test/annotation-details.test.ts::the details block > reads back into the summaries the thread shows, page text only where it was sent; packages/work-format/test/annotation-details.test.ts::the details block > reads nothing back from other text; packages/work-format/test/annotation-details.test.ts::the annotations a send names > are read with limits, and refused whole when one is malformed)

## Tasks

- [x] Desktop: take a pane's annotations by key over IPC, save their screenshots as files, sweep old ones
- [x] Client: the draft (numbered, comment quoted, captured details fenced as data), the target and picker, Send in the pane
- [x] Client: drafts into any chat's composer, with screenshot thumbnails; a draft-only composer for story sessions
- [x] Protocol and server: chat.send with image paths, read only from the attachments folder; images per provider, else listed by path
- [x] Claude: text then base64 image blocks; the transcript reads such a prompt back
- [x] Tests, journey and screens; ADR 0049
- [x] Review of PR #97: drafts kept per chat until sent or discarded; a second Send numbered on with unique screenshot names; a removed screenshot's line; Claude's total bytes and 2000 px side; lazy reads; link refusal tests; files under 300 lines
- [x] Sent back: annotations as attachments, not prompt text. The composer chip and its editable card; joined Sends
- [x] Sent back: chat.send carries the annotations; the server sends text, marked screenshots, then the details block
- [x] Sent back: the thread shows the screenshots and the chip with its read-only card, from live events and history
- [x] Sent back: what reaches the agent split by source: measured fields always, page-written text only for the user's own dev server
- [x] Sent back: tests, journey and screens (feat10-send-chip.png, feat10-send-thread.png); ADR 0049
## Notes

Shaped with the user on 2026-11-27. Send takes the annotations from the page as it drafts them; the draft is then the message (Discard drops it).
