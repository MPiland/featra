---
id: BUG-110
type: bug
title: "A conflicted merge says the story moved back when its card file is gone from its folder"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-27T01:23:37Z
history:
  - at: 2026-12-27T01:23:37Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** A story's merge conflicted, and the story's card file was deleted from its worktree before Featra
moved the card back. The message still said that the story was back in In Progress.

Seen once, while writing a test for BUG-103. The test deleted the card file while the session was being told about the
conflict. Nobody has reported it from real use.

## Acceptance criteria

- [ ] When a story's card file is gone from its worktree, a conflicted merge says that the card couldn't be moved back
- [ ] No other copy of the card is changed instead
- [ ] A regression test fails before the fix

## Tasks

- [ ] Reproduce it, and find which copy of the card was written
- [ ] Tests against the real code

## Notes

- **The cause is a guess, not checked:** without the worktree's copy, Featra may take the main checkout's copy of the
  card as the story's own and move that one.
- **Where to start:** the write in `packages/server/src/merge-conflict.ts`, and how a scan picks the copy that owns a
  story. The BUG-103 test, `packages/server/test/story-merge-conflict-untold.test.ts`, deletes the card from the
  worktree and the main checkout, so it doesn't cover this.
