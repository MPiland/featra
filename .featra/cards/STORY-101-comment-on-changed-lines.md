---
id: STORY-101
type: story
title: Comment on changed lines
status: Done
parent: FEAT-14
order: 2
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-31T22:23:21Z
history:
  - at: 2026-12-31T22:23:21Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-02T10:44:39Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-02T10:44:39Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

As a builder, I comment on lines of a change and send my comments to the agent together.

## Acceptance criteria

- [x] A comment can be put on one line or several, with the mouse or the keyboard. It shows at its lines, and in the chat's message box with the file and line numbers (test: packages/client/test/components/line-comments.test.tsx::AC1: commenting with the mouse > comments on one line: it shows under the line, and in the message box with the file and line)
- [x] Comments collect there, each can be edited or removed, and nothing is sent until the user sends the message (test: packages/client/test/components/line-comments.test.tsx::AC2: comments collect, and change until they are sent > edits and deletes them at their lines and in the message box, each with somewhere for focus to go)
- [x] The agent gets one message with the user's own text and, for each comment, the file, the lines, the code they were on and the comment (test: packages/server/test/ws-chat-comments.test.ts::AC3: comments on changed lines reach the agent in one message > has the user's text, and apart from it each comment with its file, lines and code)
- [x] Comments can be added while the agent is busy, and wait until the user sends them (test: packages/client/test/components/line-comments-sent.test.tsx::AC4: while the agent is busy > takes comments, which wait in the message box until the turn ends and the user sends)
- [x] When the lines have changed since, the comment stays, with the code it was made on, and says so (test: packages/client/test/components/line-comments-sent.test.tsx::AC5: when the lines change > stays with its code and says so when other code is there, and is sent that way)
- [x] A chat that can't take messages, such as a merged story's, doesn't offer comments and says why (test: packages/client/test/components/line-comments-refused.test.tsx::a story's session > offers none once the story is %s, and says why)

## Tasks

- [x] A line comment as an item of the chat's draft, beside the Browser pane's annotations
- [x] Comments in the Changes pane
- [x] An end-to-end journey: two comments reach the agent in one message

## Notes

- Decided with the user: comments collect and the user sends them, as annotations do.
- A comment follows its code as the agent works, and keeps the old code when that is changed or gone. The limits and the rule for which chats take comments: ADR 0079.
- A comment isn't saved to disk before it is sent.
